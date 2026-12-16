"""Scheduled announcements, reconciliation and retention."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from ..authentication.permissions import Actor
from ..errors import ApiError
from ..state import State
from . import operations
from .audit import audit

log = logging.getLogger("redguard.background")
GRACE = timedelta(minutes=15)


async def actor_by_id(state: State, discord_id: int) -> Actor | None:
    row = await state.pool.fetchrow("SELECT * FROM admins WHERE discord_id = $1", discord_id)
    owner = discord_id == state.settings.owner_user_id
    if row is None or not (row["active"] or owner):
        return None
    return Actor(id=discord_id, username=row["username"] or str(discord_id), avatar_url=None, is_owner=owner,
                 csrf_token="", session_hash=b"", permissions=frozenset(row["permissions"]),
                 all_servers=row["all_servers"], server_ids=frozenset(row["server_ids"]))


async def run_due_messages(state: State) -> None:
    due = await state.pool.fetch("SELECT * FROM scheduled_messages WHERE status = 'scheduled' AND run_at <= now() "
                                 "ORDER BY run_at LIMIT 20")
    for job in due:
        late = datetime.now(timezone.utc) - job["run_at"]
        if not bot_online(state) and late < GRACE:
            continue                                     # the bot may be back in a moment
        claimed = await state.pool.fetchval("UPDATE scheduled_messages SET status = 'dispatched' "
                                            "WHERE id = $1 AND status = 'scheduled' RETURNING 1", job["id"])
        if not claimed:
            continue
        try:
            # Permissions are checked again now: they may have changed since this was scheduled.
            actor = await actor_by_id(state, job["created_by"])
            if actor is None:
                raise ApiError(403, "FORBIDDEN", "The person who scheduled this no longer has access.")
            if late >= GRACE:
                raise ApiError(503, "BOT_OFFLINE", "The bot was offline for more than 15 minutes after the planned time.")
            params, server, confirmation = await operations.prepare(
                state, actor, job["server_id"], "message.send", job["params"], "SEND")
            entry = await operations.start(state, actor, server, "message.send", params, confirmation,
                                           f"schedule-{job['id']}")
            await state.pool.execute("UPDATE scheduled_messages SET operation_id = $2::uuid WHERE id = $1",
                                     job["id"], entry["operation_id"])
        except ApiError as exc:
            await state.pool.execute("UPDATE scheduled_messages SET status = 'missed' WHERE id = $1", job["id"])
            await audit(state, "message.schedule_missed", "message", administrator_id=job["created_by"],
                        status="failed", server_id=job["server_id"], resource_id=str(job["channel_id"]),
                        resource_name=job["channel_name"], error_code=exc.code, error_message=exc.message)
        state.hub.to_admins("schedule", job["server_id"], server_id=str(job["server_id"]))


def bot_online(state: State) -> bool:
    return state.bot.uses_https or state.bot.socket_connected


async def scheduler_loop(state: State) -> None:
    while True:
        try:
            await run_due_messages(state)
            upcoming = await state.pool.fetchval("SELECT min(run_at) FROM scheduled_messages WHERE status = 'scheduled'")
            wait = 20.0
            if upcoming:
                wait = min(20.0, max(1.0, (upcoming - datetime.now(timezone.utc)).total_seconds()))
        except Exception:
            log.exception("scheduler pass failed")
            wait = 20.0
        await asyncio.sleep(wait)


async def purge(state: State) -> None:
    keep = timedelta(days=state.settings.security_log_days)
    pool = state.pool
    await pool.execute("DELETE FROM sessions WHERE expires_at < now() OR last_seen_at < now() - $1::interval",
                       timedelta(minutes=state.settings.session_idle_minutes))
    await pool.execute("DELETE FROM oauth_states WHERE expires_at < now()")
    await pool.execute("DELETE FROM login_tickets WHERE expires_at < now()")
    await pool.execute("DELETE FROM security_events WHERE created_at < now() - $1::interval", keep)
    await pool.execute("DELETE FROM media WHERE expires_at < now()")
    await pool.execute("UPDATE reviews SET sender_hash = NULL WHERE sender_hash IS NOT NULL AND created_at < now() - $1::interval", keep)
    state.limiter.prune()


async def maintenance_loop(state: State) -> None:
    ticks = 0
    while True:
        try:
            if ticks % 60 == 0:
                await purge(state)
            await operations.reconcile(state)
        except Exception:
            log.exception("maintenance pass failed")
        ticks += 1
        await asyncio.sleep(60)
