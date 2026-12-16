"""The life of an operation: validate, record, dispatch, follow, finish."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from pydantic import ValidationError

from ..authentication.permissions import Actor
from ..authentication.sessions import check_scope
from ..errors import ApiError, not_found
from ..models.actions import ACTIONS, ChannelBulkCreate, MessageSend
from ..state import State
from .audit import LIST_COLUMNS, TERMINAL, public_row
from .botlink import BotOffline, BotTimeout

log = logging.getLogger("redguard.operations")
MESSAGES_PER_HOUR = 60
MANAGEMENT = ("server", "channel", "role", "message", "invitation", "backup")
_tasks: set[asyncio.Task[None]] = set()


def validation_error(exc: ValidationError) -> ApiError:
    first = exc.errors(include_url=False, include_input=False)[0]
    where = " → ".join(str(p) for p in first["loc"])
    message = first["msg"].removeprefix("Value error, ")
    return ApiError(422, "INVALID", f"{where}: {message}" if where else message[0].upper() + message[1:])


def confirmation_phrase(action: str, server_name: str) -> str:
    return "SEND" if action == "message.send" else server_name


async def prepare(state: State, actor: Actor, server_id: int, action_name: str, raw: dict[str, Any],
                  confirm: str | None) -> tuple[Any, dict[str, Any], dict[str, Any] | None]:
    """Everything that can be refused before an operation exists. Returns (params, server, confirmation)."""
    action = ACTIONS.get(action_name)
    if action is None:
        raise ApiError(422, "UNKNOWN_ACTION", "That action doesn't exist.")
    await check_scope(state, actor, server_id, action.permission)
    server = await state.pool.fetchrow("SELECT * FROM servers WHERE server_id = $1", server_id)
    if server is None:
        raise not_found("That server")
    if not server["connected"]:
        raise ApiError(409, "NOT_CONNECTED", "The bot is no longer in that server.")
    try:
        params = action.model.model_validate(raw)
    except ValidationError as exc:
        raise validation_error(exc) from None
    confirmation = None
    if action.needs_confirmation(params):
        phrase = confirmation_phrase(action_name, server["name"])
        if (confirm or "").strip() != phrase:
            raise ApiError(428, "CONFIRMATION_REQUIRED", f'Type "{phrase}" to confirm this action.')
        confirmation = {"phrase": phrase, "typed": True}
    if isinstance(params, MessageSend):
        await _check_media(state, params.media_ids(), "message")
    if action_name == "server.update" and params.icon_media_id:
        await _check_media(state, [params.icon_media_id], "icon")
    return params, dict(server), confirmation


async def _check_media(state: State, ids: list[UUID], purpose: str) -> None:
    if ids:
        found = await state.pool.fetchval(
            "SELECT count(*) FROM media WHERE id = ANY($1::uuid[]) AND purpose = $2 "
            "AND (expires_at IS NULL OR expires_at > now())", list(set(ids)), purpose)
        if found != len(set(ids)):
            raise ApiError(422, "MEDIA_EXPIRED", "An uploaded image is no longer available. Please upload it again.")


async def _check_message_limits(state: State, server_id: int, params: MessageSend, dumped: dict[str, Any]) -> None:
    sent = await state.pool.fetchval(
        """SELECT coalesce(sum(CASE WHEN status IN ('pending','running')
                                    THEN (request_params->>'quantity')::int ELSE quantity END), 0)
           FROM activity_logs WHERE server_id = $1 AND action_type = 'message.send'
             AND requested_at > now() - interval '1 hour' AND status IN ('pending','running','completed','failed','cancelled')""",
        server_id)
    if sent + params.quantity > MESSAGES_PER_HOUR:
        raise ApiError(429, "MESSAGE_LIMIT", f"REDGUARD sends at most {MESSAGES_PER_HOUR} messages an hour per server "
                                             f"({sent} used).")
    duplicate = await state.pool.fetchval(
        """SELECT 1 FROM activity_logs WHERE server_id = $1 AND action_type = 'message.send' AND request_params = $2
             AND requested_at > now() - interval '60 seconds' AND status IN ('pending','running','completed')""",
        server_id, dumped)
    if duplicate:
        raise ApiError(409, "DUPLICATE_MESSAGE", "That exact message was just sent. Wait a minute to send it again.")


async def submit(state: State, actor: Actor, server_id: int, action_name: str, raw: dict[str, Any], *,
                 confirm: str | None, idempotency_key: str) -> dict[str, Any]:
    params, server, confirmation = await prepare(state, actor, server_id, action_name, raw, confirm)
    return await start(state, actor, server, action_name, params, confirmation, idempotency_key)


async def start(state: State, actor: Actor, server: dict[str, Any], action_name: str, params: Any,
                confirmation: dict[str, Any] | None, idempotency_key: str) -> dict[str, Any]:
    existing = await state.pool.fetchrow(
        f"SELECT {LIST_COLUMNS} FROM activity_logs WHERE administrator_id = $1 AND idempotency_key = $2",
        actor.id, idempotency_key)
    if existing:
        return public_row(existing)
    action, server_id = ACTIONS[action_name], server["server_id"]
    state.limiter.hit(f"ops:{actor.id}", 60, 60)
    dumped = params.model_dump(mode="json", exclude_unset=True)
    if isinstance(params, MessageSend):
        dumped = params.model_dump(mode="json", exclude_none=True)
        await _check_message_limits(state, server_id, params, dumped)

    wire = dict(dumped)
    if isinstance(params, ChannelBulkCreate):
        wire["names"] = params.names()
    if action_name == "backup.restore":
        backup = await state.pool.fetchval("SELECT data FROM backups WHERE id = $1 AND server_id = $2",
                                           params.backup_id, server_id)
        if backup is None:
            raise not_found("That backup")
        wire["backup"] = backup

    target = action.target(params)
    row = await state.pool.fetchrow(
        f"""INSERT INTO activity_logs (server_id, server_name_snapshot, administrator_id, administrator_name,
                action_type, action_category, target_resource_id, status, request_params, confirmation, idempotency_key)
            VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10)
            ON CONFLICT (administrator_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            RETURNING {LIST_COLUMNS}""",
        server_id, server["name"], actor.id, actor.username, action_name, action.category,
        str(target) if target else None, dumped, confirmation, idempotency_key)
    if row is None:   # the same click arrived twice at the same moment
        row = await state.pool.fetchrow(
            f"SELECT {LIST_COLUMNS} FROM activity_logs WHERE administrator_id = $1 AND idempotency_key = $2",
            actor.id, idempotency_key)
        return public_row(row)
    entry = public_row(row)
    await state.hub.activity(entry)
    body = {"operation_id": entry["operation_id"], "action": action_name, "guild_id": str(server_id),
            "actor_id": str(actor.id), "actor_name": actor.username, "params": wire,
            "protected_channel_ids": [str(c) for c in server["protected_channel_ids"]]}
    task = asyncio.create_task(_dispatch(state, row["operation_id"], body))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return entry


async def _dispatch(state: State, operation_id: UUID, body: dict[str, Any]) -> None:
    try:
        reply = await state.bot.request("execute", body)
        if "error" in reply:
            error = reply["error"]
            await finish(state, operation_id, "rejected", error["code"], error["message"])
    except BotOffline as exc:
        await finish(state, operation_id, "failed", "BOT_OFFLINE", f"{exc} Nothing was changed in Discord.")
    except BotTimeout:
        # The bot may have received it. Never guess: reconcile() asks the bot what happened.
        log.warning("no answer for operation %s, leaving it open for reconciliation", operation_id)
    except Exception:
        log.exception("dispatch failed for operation %s", operation_id)
        await finish(state, operation_id, "failed", "INTERNAL", "The website could not hand this over to the bot.")


async def finish(state: State, operation_id: UUID, status: str, code: str | None, message: str | None) -> None:
    row = await state.pool.fetchrow(
        f"""UPDATE activity_logs SET status = $2, error_code = $3, error_message = $4, completed_at = now(),
                duration_ms = (extract(epoch FROM now() - coalesce(started_at, requested_at)) * 1000)::int
            WHERE operation_id = $1 AND status IN ('pending','running') RETURNING {LIST_COLUMNS}""",
        operation_id, status, code, message)
    if row:
        await state.hub.activity(public_row(row))


def _time(value: Any) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


async def apply_event(state: State, event: dict[str, Any]) -> None:
    """Store one bot event. Safe to call any number of times with the same event."""
    event_id, operation_id = UUID(event["event_id"]), UUID(event["operation_id"])
    status = event["status"]
    stored = {k: v for k, v in event.items() if k != "artifact"}
    async with state.pool.acquire() as conn, conn.transaction():
        fresh = await conn.fetchval(
            "INSERT INTO activity_events (event_id, operation_id, status, payload, occurred_at) "
            "VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING 1",
            event_id, operation_id, status, stored, _time(event["occurred_at"]))
        if not fresh:
            return
        artifact = event.get("artifact")
        if artifact and artifact["kind"] == "backup":
            data = artifact["data"]
            await conn.execute(
                """INSERT INTO backups (server_id, server_name, operation_id, label, automatic, data, channel_count,
                                        role_count, created_by)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (operation_id) DO NOTHING""",
                int(event["server_id"]), event["server_name"], operation_id, artifact.get("label", ""),
                artifact.get("automatic", False), data, len(data["channels"]), len(data["roles"]),
                int(event["administrator_id"]) if event.get("administrator_id") else None)
        if event["kind"] == "bot":
            row = await conn.fetchrow(
                f"""INSERT INTO activity_logs (operation_id, server_id, server_name_snapshot, action_type,
                        action_category, status, result, error_code, error_message, requested_at, started_at,
                        completed_at, duration_ms, administrator_id, administrator_name, target_resource_id,
                        target_resource_name, before_state, after_state, quantity)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$10,0,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (operation_id) DO NOTHING
                    RETURNING {LIST_COLUMNS}""",
                operation_id, int(event["server_id"]) if event.get("server_id") else None, event.get("server_name"),
                event["action"], event.get("category", "bot"), status, event.get("result"), event.get("error_code"),
                event.get("error_message"), _time(event["occurred_at"]),
                int(event["administrator_id"]) if event.get("administrator_id") else None, event.get("administrator_name"),
                event.get("resource_id"), event.get("resource_name"), event.get("before"), event.get("after"), event.get("quantity") or 0)
        else:
            row = await conn.fetchrow(
                f"""UPDATE activity_logs SET status = $2, started_at = coalesce(started_at, $3), completed_at = $4,
                        target_resource_id = coalesce($5, target_resource_id),
                        target_resource_name = coalesce($6, target_resource_name),
                        before_state = coalesce($7, before_state), after_state = coalesce($8, after_state),
                        result = coalesce($9, result), error_code = $10, error_message = $11,
                        quantity = coalesce($12, quantity), duration_ms = $13
                    WHERE operation_id = $1 AND status IN ('pending','running') RETURNING {LIST_COLUMNS}""",
                operation_id, status, _time(event.get("started_at")),
                _time(event["occurred_at"]) if status in TERMINAL else None, event.get("resource_id"),
                event.get("resource_name"), event.get("before"), event.get("after"), event.get("result"),
                event.get("error_code"), event.get("error_message"), event.get("quantity"), event.get("duration_ms"))
    if row:
        await state.hub.activity(public_row(row))


async def reconcile(state: State) -> None:
    """Ask the bot about operations that have been open for too long."""
    rows = await state.pool.fetch(
        "SELECT operation_id FROM activity_logs WHERE status IN ('pending','running') AND requested_at < now() - $1::interval "
        "ORDER BY requested_at LIMIT 100", timedelta(seconds=90))
    if not rows:
        return
    ids = [str(r["operation_id"]) for r in rows]
    try:
        reply = await state.bot.request("op.status", {"operation_ids": ids})
    except (BotOffline, BotTimeout):
        return
    for operation_id, known in reply["data"].items():
        if known == "unknown":
            await finish(state, UUID(operation_id), "failed", "OUTCOME_UNKNOWN",
                         "The bot has no record of this operation, most likely because it restarted before starting it. "
                         "Check the server before trying again.")


async def wait_for_tasks() -> None:
    if _tasks:
        await asyncio.wait(_tasks, timeout=10)
