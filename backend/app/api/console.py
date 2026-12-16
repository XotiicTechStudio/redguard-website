"""The website's side of the bot's ! commands.

A ! command is the same request as a click on the dashboard: it goes through operations.submit() with the
same permissions, validation, confirmation, limits and audit record. It only works in HOME_SERVER_ID.
"""
from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..authentication.permissions import Actor
from ..authentication.sessions import check_scope
from ..errors import ApiError, not_found
from ..security.uploads import clean_image
from ..models.requests import ProtectedChannels, ScheduleRequest
from ..services import operations
from ..services.activity_query import visible
from ..services.audit import LIST_COLUMNS, public_row
from ..services.background import actor_by_id
from ..state import State, get_state
from ..statistics import queries
from . import activity, servers
from .internal import signed, signed_bytes

router = APIRouter(prefix="/internal/bot/console", include_in_schema=False)


async def _actor(state: State, body: dict[str, Any]) -> tuple[Actor, int]:
    server_id = int(body["guild_id"])
    if not state.settings.home_server_id or server_id != state.settings.home_server_id:
        raise ApiError(403, "NOT_HOME", "Commands with ! only work in the home server.")
    actor = await actor_by_id(state, int(body["actor_id"]))
    if actor is None:
        raise ApiError(403, "NOT_SET", "You aren't on the REDGUARD allowlist.")
    return actor, server_id


def _uuid(text: str) -> UUID:
    try:
        return UUID(text)
    except ValueError:
        raise ApiError(422, "INVALID", "That isn't a valid ID.") from None


@router.post("/run")
async def run(body: dict = Depends(signed), state: State = Depends(get_state)):
    actor, server_id = await _actor(state, body)
    # The message ID makes it idempotent: one message can never start two operations.
    return await operations.submit(state, actor, server_id, body["action"], body["params"], confirm=body.get("confirm"),
                                   idempotency_key=f"discord-{int(body['message_id'])}")


@router.post("/query")
async def query(body: dict = Depends(signed), state: State = Depends(get_state)):
    actor, server_id = await _actor(state, body)
    what = body["what"]
    if what == "operation":
        row = await state.pool.fetchrow(f"SELECT {LIST_COLUMNS}, after_state FROM activity_logs WHERE operation_id = $1 "
                                        "AND administrator_id = $2", _uuid(body["operation_id"]), actor.id)
        if row is None:
            raise not_found("That operation")
        return public_row(row)
    if what == "status":
        return await queries.overview(state, actor)
    if what == "backups":
        await check_scope(state, actor, server_id, "backups.create")
        rows = await state.pool.fetch("SELECT id, label, automatic, channel_count, role_count, created_at FROM backups "
                                      "WHERE server_id = $1 ORDER BY created_at DESC LIMIT 10", server_id)
        return {"items": [{**dict(r), "id": str(r["id"]), "created_at": r["created_at"].isoformat()} for r in rows]}
    if what == "activity":
        await check_scope(state, actor, server_id, "logs.view")
        args: list = [server_id]
        clause = " AND ".join(["server_id = $1", *visible(actor, args)])
        rows = await state.pool.fetch(f"SELECT {LIST_COLUMNS} FROM activity_logs WHERE {clause} "
                                      "ORDER BY requested_at DESC LIMIT 10", *args)
        return {"items": [public_row(r) for r in rows]}
    if what == "protect":
        await check_scope(state, actor, server_id, "channels.delete")
        now = set(await state.pool.fetchval("SELECT protected_channel_ids FROM servers WHERE server_id = $1", server_id) or [])
        chosen = {int(c) for c in body["channel_ids"]}
        return await servers.protect(server_id, ProtectedChannels(channel_ids=sorted(now | chosen if body["on"] else now - chosen)), actor, state)
    if what in ("schedule", "scheduled", "unschedule"):
        await check_scope(state, actor, server_id, "messages.send")
        if what == "scheduled":
            return {"items": await servers.list_schedule(server_id, actor, state)}
        if what == "unschedule":
            return await servers.cancel_schedule(server_id, _uuid(body["job_id"]), actor, state)
        return await servers.create_schedule(server_id, ScheduleRequest(params=body["params"], run_at=body["run_at"], confirm=body.get("confirm")), actor, state)
    if what == "cancel":
        return await activity.cancel(_uuid(body["operation_id"]), actor, state)
    raise ApiError(422, "INVALID", "Unknown query.")


@router.post("/media")
async def media(data: bytes = Depends(signed_bytes), guild_id: int = Query(), actor_id: int = Query(),
                purpose: str = Query(pattern="^(icon|message)$"), filename: str = Query(max_length=100),
                state: State = Depends(get_state)):
    """An image attached to a ! command, validated exactly like an upload on the website."""
    actor, server_id = await _actor(state, {"guild_id": guild_id, "actor_id": actor_id})
    await check_scope(state, actor, server_id, "server.settings" if purpose == "icon" else "messages.send")
    state.limiter.hit(f"upload:{actor.id}", 30, 600)
    image = await clean_image(data, filename, purpose)
    media_id = await state.pool.fetchval(
        "INSERT INTO media (purpose, filename, mime, data, width, height, uploaded_by, expires_at) "
        "VALUES ($1,$2,$3,$4,$5,$6,$7, now() + $8::interval) RETURNING id",
        purpose, image.filename, image.mime, image.data, image.width, image.height, actor.id, timedelta(days=1))
    return {"id": str(media_id)}
