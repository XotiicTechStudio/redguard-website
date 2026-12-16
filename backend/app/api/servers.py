from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from ..authentication.permissions import Actor
from ..authentication.sessions import current_actor, scoped
from ..errors import ApiError, not_found
from ..models.requests import OperationRequest, ProtectedChannels, ScheduleRequest
from ..services import operations
from ..services.audit import audit
from ..state import State, get_state
from ..statistics import queries

router = APIRouter(prefix="/api", tags=["servers"])

_CARD = """SELECT s.*, (SELECT count(*) FROM activity_logs a WHERE a.server_id = s.server_id AND a.administrator_id IS NOT NULL
                        AND a.action_category IN ('server','channel','role','message','invitation','backup')) AS operations,
                  (SELECT max(created_at) FROM backups b WHERE b.server_id = s.server_id) AS last_backup_at
           FROM servers s """


def _card(row) -> dict:
    return {"id": str(row["server_id"]), "name": row["name"], "icon_url": row["icon_url"],
            "member_count": row["member_count"], "channel_count": row["channel_count"],
            "role_count": row["role_count"], "connected": row["connected"], "operations": row["operations"],
            "last_backup_at": row["last_backup_at"].isoformat() if row["last_backup_at"] else None,
            "protected_channel_ids": [str(c) for c in row["protected_channel_ids"]],
            "first_seen_at": row["first_seen_at"].isoformat(), "updated_at": row["updated_at"].isoformat()}


@router.get("/overview")
async def overview(actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    return await queries.overview(state, actor)


@router.get("/servers")
async def list_servers(actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    rows = await state.pool.fetch(_CARD + "WHERE $1::bigint[] IS NULL OR s.server_id = ANY($1) "
                                          "ORDER BY s.connected DESC, lower(s.name)", actor.scope)
    return [_card(r) for r in rows]


@router.get("/servers/{server_id}")
async def server(server_id: int, actor: Actor = Depends(scoped()), state: State = Depends(get_state)):
    row = await state.pool.fetchrow(_CARD + "WHERE s.server_id = $1", server_id)
    if row is None:
        raise not_found("That server")
    return _card(row)


@router.get("/servers/{server_id}/live")
async def live(server_id: int, actor: Actor = Depends(scoped()), state: State = Depends(get_state)):
    """Channels, roles and settings straight from the bot's gateway cache, plus what this person may do there."""
    return await state.bot.query("guild.detail", {"guild_id": str(server_id), "actor_id": str(actor.id)})


@router.get("/servers/{server_id}/invites")
async def invites(server_id: int, actor: Actor = Depends(scoped("invites.manage")), state: State = Depends(get_state)):
    return await state.bot.query("guild.invites", {"guild_id": str(server_id), "actor_id": str(actor.id)})


@router.put("/servers/{server_id}/protected-channels")
async def protect(server_id: int, body: ProtectedChannels, actor: Actor = Depends(scoped("channels.delete")),
                  state: State = Depends(get_state)):
    ids = sorted(set(body.channel_ids))
    async with state.pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow("SELECT name, protected_channel_ids FROM servers WHERE server_id = $1 FOR UPDATE", server_id)
        if row is None:
            raise not_found("That server")
        await conn.execute("UPDATE servers SET protected_channel_ids = $2 WHERE server_id = $1", server_id, ids)
    await audit(state, "channel.protection", "channel", actor=actor, server_id=server_id, server_name=row["name"],
                before=[str(c) for c in row["protected_channel_ids"]], after=[str(c) for c in ids],
                result=f"{len(ids)} channel(s) protected from deletion")
    return {"channel_ids": [str(c) for c in ids]}


@router.post("/servers/{server_id}/operations", status_code=202)
async def run(server_id: int, body: OperationRequest, actor: Actor = Depends(current_actor),
              state: State = Depends(get_state)):
    return await operations.submit(state, actor, server_id, body.action, body.params, confirm=body.confirm,
                                   idempotency_key=body.idempotency_key)


# --- Scheduled announcements ---------------------------------------------------

def _schedule(row) -> dict:
    return {"id": str(row["id"]), "channel_id": str(row["channel_id"]), "channel_name": row["channel_name"],
            "params": row["params"], "run_at": row["run_at"].isoformat(), "status": row["status"],
            "operation_id": str(row["operation_id"]) if row["operation_id"] else None}


@router.get("/servers/{server_id}/schedule")
async def list_schedule(server_id: int, actor: Actor = Depends(scoped("messages.send")), state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT * FROM scheduled_messages WHERE server_id = $1 "
                                  "ORDER BY (status = 'scheduled') DESC, run_at DESC LIMIT 50", server_id)
    return [_schedule(r) for r in rows]


@router.post("/servers/{server_id}/schedule", status_code=201)
async def create_schedule(server_id: int, body: ScheduleRequest, actor: Actor = Depends(scoped("messages.send")),
                          state: State = Depends(get_state)):
    now = datetime.now(timezone.utc)
    if not now + timedelta(seconds=30) <= body.run_at <= now + timedelta(days=90):
        raise ApiError(422, "INVALID", "Choose a time between one minute and 90 days from now.")
    open_jobs = await state.pool.fetchval("SELECT count(*) FROM scheduled_messages WHERE server_id = $1 "
                                          "AND status = 'scheduled'", server_id)
    if open_jobs >= 25:
        raise ApiError(409, "LIMIT", "A server can have at most 25 scheduled messages.")
    params, _, confirmation = await operations.prepare(state, actor, server_id, "message.send", body.params, body.confirm)
    detail = await state.bot.query("guild.detail", {"guild_id": str(server_id), "actor_id": str(actor.id)})
    channel = next((c for c in detail["channels"] if c["id"] == str(params.channel_id)), None)
    if channel is None:
        raise not_found("That channel")
    async with state.pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow(
            "INSERT INTO scheduled_messages (server_id, channel_id, channel_name, params, run_at, created_by) "
            "VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", server_id, params.channel_id, channel["name"],
            params.model_dump(mode="json", exclude_none=True), body.run_at, actor.id)
        # Keep uploaded images until a day after the message is due.
        await conn.execute("UPDATE media SET expires_at = greatest(expires_at, $2) WHERE id = ANY($1::uuid[])",
                           params.media_ids(), body.run_at + timedelta(days=1))
    await audit(state, "message.schedule", "message", actor=actor, server_id=server_id, resource_id=str(params.channel_id),
                resource_name=f"#{channel['name']}", after={"run_at": body.run_at.isoformat()}, confirmation=confirmation,
                result=f"Scheduled for {body.run_at.astimezone(timezone.utc):%Y-%m-%d %H:%M} UTC")
    return _schedule(row)


@router.delete("/servers/{server_id}/schedule/{job_id}")
async def cancel_schedule(server_id: int, job_id: UUID, actor: Actor = Depends(scoped("messages.send")),
                          state: State = Depends(get_state)):
    row = await state.pool.fetchrow("UPDATE scheduled_messages SET status = 'cancelled' WHERE id = $1 AND server_id = $2 "
                                    "AND status = 'scheduled' RETURNING *", job_id, server_id)
    if row is None:
        raise ApiError(409, "ALREADY_FINISHED", "That message was already sent or cancelled.")
    await audit(state, "message.schedule_cancel", "message", actor=actor, server_id=server_id,
                resource_id=str(row["channel_id"]), resource_name=f"#{row['channel_name']}", result="Scheduled message cancelled")
    return _schedule(row)


# --- Backups -------------------------------------------------------------------

@router.get("/servers/{server_id}/backups")
async def list_backups(server_id: int, actor: Actor = Depends(scoped("backups.create")), state: State = Depends(get_state)):
    rows = await state.pool.fetch(
        """SELECT b.id, b.operation_id, b.label, b.automatic, b.channel_count, b.role_count, b.created_at,
                  a.username AS created_by, pg_column_size(b.data) AS bytes
           FROM backups b LEFT JOIN admins a ON a.discord_id = b.created_by WHERE server_id = $1
           ORDER BY b.created_at DESC LIMIT 100""", server_id)
    return [{**dict(r), "id": str(r["id"]), "operation_id": str(r["operation_id"]),
             "created_at": r["created_at"].isoformat()} for r in rows]


async def _backup(state: State, server_id: int, backup_id: UUID):
    row = await state.pool.fetchrow("SELECT * FROM backups WHERE id = $1 AND server_id = $2", backup_id, server_id)
    if row is None:
        raise not_found("That backup")
    return row


@router.get("/servers/{server_id}/backups/{backup_id}")
async def view_backup(server_id: int, backup_id: UUID, actor: Actor = Depends(scoped("backups.create")),
                      state: State = Depends(get_state)):
    row = await _backup(state, server_id, backup_id)
    return {"id": str(row["id"]), "label": row["label"], "created_at": row["created_at"].isoformat(), "data": row["data"]}


@router.get("/servers/{server_id}/backups/{backup_id}/download")
async def download_backup(server_id: int, backup_id: UUID, actor: Actor = Depends(scoped("backups.create")),
                          state: State = Depends(get_state)):
    row = await _backup(state, server_id, backup_id)
    await audit(state, "backup.download", "backup", actor=actor, server_id=server_id, resource_id=str(backup_id),
                result="Backup downloaded")
    body = json.dumps({"format": "redguard-backup", "server_id": str(server_id), "server_name": row["server_name"],
                       "created_at": row["created_at"].isoformat(), "data": row["data"]}, indent=2, ensure_ascii=False)
    name = f"redguard-backup-{server_id}-{row['created_at']:%Y%m%d-%H%M}.json"
    return Response(body, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/servers/{server_id}/backups/{backup_id}/plan")
async def plan(server_id: int, backup_id: UUID, actor: Actor = Depends(scoped("backups.restore")),
               state: State = Depends(get_state)):
    """What a restore would change right now, without changing anything."""
    row = await _backup(state, server_id, backup_id)
    return await state.bot.query("backup.plan", {"guild_id": str(server_id), "actor_id": str(actor.id), "backup": row["data"]})
