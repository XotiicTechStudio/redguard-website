"""Endpoints for the Discloud bot only. Every request must carry a valid, fresh, unused signature."""
from __future__ import annotations

import json
import logging
from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, WebSocket

from ..errors import ApiError, not_found
from ..security.crypto import client_hash
from ..security.events import record_security_event
from ..security.protocol import BOT_TO_API, MAX_BODY_BYTES, ProtocolError, verify_request
from ..services import operations, wall
from ..services.audit import audit
from ..state import State, get_state
from ..statistics.queries import bot_status

log = logging.getLogger("redguard.internal")
router = APIRouter(prefix="/internal/bot", include_in_schema=False)


def _path(conn: Request | WebSocket) -> str:
    return conn.url.path + (f"?{conn.url.query}" if conn.url.query else "")


async def _refused(state: State, conn: Request | WebSocket, exc: ProtocolError) -> None:
    client = client_hash(state.settings, conn)
    log.warning("refused a service request: %s", exc.code)
    try:
        state.limiter.hit(f"badsig:{client}", 5, 600)
        await record_security_event(state, "bad_service_signature", client, {"reason": exc.code})
    except ApiError:
        pass


async def signed(request: Request, state: State = Depends(get_state)) -> dict[str, Any]:
    body = await request.body()
    try:
        if len(body) > MAX_BODY_BYTES:
            raise ProtocolError("too_large", "Message is too large.")
        verify_request(state.settings.bot_secret, BOT_TO_API, request.method, _path(request), request.headers, body, state.nonces)
    except ProtocolError as exc:
        await _refused(state, request, exc)
        raise ApiError(401, "UNSIGNED", "A valid service signature is required.") from None
    return json.loads(body) if body else {}


@router.websocket("/link")
async def link(socket: WebSocket) -> None:
    state: State = socket.app.state.redguard
    try:
        verify_request(state.settings.bot_secret, BOT_TO_API, "GET", _path(socket), socket.headers, b"", state.nonces)
    except ProtocolError as exc:
        await _refused(state, socket, exc)
        await socket.close(4401)
        return
    await socket.accept()
    log.info("bot link opened")
    state.hub.to_admins("bot", status=await bot_status(state))
    await state.bot.serve(socket)
    log.info("bot link closed")
    state.hub.to_admins("bot", status=await bot_status(state))


@router.post("/events")
async def events(body: dict = Depends(signed), state: State = Depends(get_state)):
    """Acknowledges each event only after it is committed, so the bot can safely retry the rest."""
    acked, refused = [], []
    for event in body["events"][:200]:
        try:
            await operations.apply_event(state, event)
            acked.append(event["event_id"])
        except (KeyError, ValueError, TypeError) as exc:     # malformed: retrying can never help
            log.error("refused malformed event %s: %r", event.get("event_id"), exc)
            refused.append(event.get("event_id"))
    if any(e.get("status") in operations.TERMINAL for e in body["events"]):
        state.hub.to_admins("stats")
    return {"acked": acked, "refused": refused}


async def _upsert_guild(state: State, g: dict[str, Any]) -> None:
    server_id = int(g["id"])
    known = await state.pool.fetchrow("SELECT connected FROM servers WHERE server_id = $1", server_id)
    await state.pool.execute(
        """INSERT INTO servers (server_id, name, icon_url, owner_id, member_count, channel_count, role_count)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (server_id) DO UPDATE SET name=$2, icon_url=$3, owner_id=$4, member_count=coalesce($5, servers.member_count),
               channel_count=$6, role_count=$7, connected=TRUE, left_at=NULL, updated_at=now()""",
        server_id, g["name"], g.get("icon_url"), int(g["owner_id"]) if g.get("owner_id") else None, g.get("member_count"),
        g["channel_count"], g["role_count"])
    if known is None or not known["connected"]:
        await audit(state, "server.detected", "server", server_id=server_id, server_name=g["name"], result=f"Connected to {g['name']}")


async def _forget_guild(state: State, server_id: int) -> None:
    name = await state.pool.fetchval("UPDATE servers SET connected = FALSE, left_at = now(), updated_at = now() "
                                     "WHERE server_id = $1 AND connected RETURNING name", server_id)
    if name is None:
        return
    # Its owner can no longer use /wall there, so a public entry must not outlive the connection.
    if await wall.take_down(state, server_id):
        state.hub.to_public("wall")
    await audit(state, "server.removed", "server", server_id=server_id, server_name=name,
                result=f"The bot is no longer in {name}. History is kept.")


@router.post("/state")
async def bot_state(body: dict = Depends(signed), state: State = Depends(get_state)):
    kind = body["type"]
    if kind == "heartbeat":
        me = body.get("bot") or {}
        await state.pool.execute(
            """UPDATE bot_status SET gateway_ready=$1, latency_ms=$2, started_at=$3, bot_id=coalesce($4, bot_id),
                   bot_name=coalesce($5, bot_name), bot_avatar=coalesce($6, bot_avatar), version=$7, outbox_depth=$8, last_seen_at=now()""",
            body["gateway_ready"], body.get("latency_ms"), datetime.fromisoformat(body["started_at"]),
            int(me["id"]) if me.get("id") else None, me.get("name"), me.get("avatar_url"), body.get("version"), body.get("outbox_depth", 0))
        state.hub.to_admins("bot", status=await bot_status(state))
        return {"ok": True}
    if kind == "guilds":                                     # the complete list: anything missing is gone
        for guild in body["guilds"]:
            if not guild.get("unavailable"):                 # in an outage: still ours, but nothing new to store
                await _upsert_guild(state, guild)
        present = [int(g["id"]) for g in body["guilds"]]
        for row in await state.pool.fetch("SELECT server_id FROM servers WHERE connected AND NOT (server_id = ANY($1::bigint[]))", present):
            await _forget_guild(state, row["server_id"])
        state.hub.to_admins("servers")
    elif kind == "guild":
        await _upsert_guild(state, body["guild"])
        state.hub.to_admins("servers", int(body["guild"]["id"]), server_id=body["guild"]["id"])
    elif kind == "guild_removed":
        await _forget_guild(state, int(body["guild_id"]))
        state.hub.to_admins("servers")
    else:
        raise ApiError(422, "INVALID", "Unknown state message.")
    return {"ok": True}


@router.get("/media/{media_id}", dependencies=[Depends(signed)])
async def media(media_id: UUID, state: State = Depends(get_state)):
    row = await state.pool.fetchrow("SELECT filename, mime, data FROM media WHERE id = $1", media_id)
    if row is None:
        raise not_found("That image")
    return Response(row["data"], media_type=row["mime"], headers={"X-Filename": row["filename"]})


@router.get("/wall/{server_id}", dependencies=[Depends(signed)])
async def wall_entry(server_id: int, state: State = Depends(get_state)):
    r = await state.pool.fetchrow("SELECT * FROM wall_entries WHERE server_id = $1", server_id)
    if r is None or r["status"] in ("declined", "removed"):
        return {"entry": None}
    return {"entry": {"status": r["status"], "content_hash": r["content_hash"], "server_name": r["server_name"], "reason": r["reason"],
                      "event_at": r["event_at"].isoformat(), "invite_url": r["invite_url"],
                      "image_id": str(r["image_id"]) if r["image_id"] else None}}


@router.post("/wall/{server_id}")
async def wall_decision(server_id: int, body: dict = Depends(signed), state: State = Depends(get_state)):
    if body.get("decision") not in ("approve", "decline", "optout"):
        raise ApiError(422, "INVALID", "Unknown decision.")
    return await wall.decide(state, server_id, int(body["user_id"]), body["decision"], body.get("content_hash"))
