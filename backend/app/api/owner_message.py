"""A direct message to the owner of a server: once by itself when the bot is added, or when the REDGUARD owner sends it.

There is deliberately no "message everyone" button: Discord removes bots that send unrequested messages in bulk."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from ..authentication.permissions import Actor
from ..authentication.sessions import owner_only
from ..errors import ApiError, not_found
from ..models.requests import OwnerMessageSend, OwnerMessageSettings
from ..services.audit import audit
from ..services.botlink import BotOffline, BotTimeout
from ..state import State, get_state
from .internal import signed

router = APIRouter(tags=["owner message"])
DEFAULT = """Well, well, well... {owner}.

Someone let me into **{server}**, so now I'm watching the door.

I left something for you. Open it, turn your sound on and answer one question honestly. I'll know."""


def _content(state: State, text: str | None) -> dict[str, str]:
    origin = state.settings.origin
    return {"text": text or DEFAULT, "link": origin + "/", "image": origin + "/assets/brand/banner.webp"}


@router.get("/api/owner/owner-message")
async def read(_: Actor = Depends(owner_only), state: State = Depends(get_state)):
    row = await state.pool.fetchrow("SELECT enabled, message FROM owner_message")
    return {"enabled": row["enabled"], "message": row["message"] or DEFAULT, "default": DEFAULT, "link": state.settings.origin + "/"}


@router.put("/api/owner/owner-message")
async def write(body: OwnerMessageSettings, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    text = None if not body.message or body.message == DEFAULT else body.message
    await state.pool.execute("UPDATE owner_message SET enabled = $1, message = $2, updated_at = now()", body.enabled, text)
    await audit(state, "owner_message.settings", "system", actor=actor, after={"enabled": body.enabled, "message": text},
                result="Message to server owners changed")
    return await read(actor, state)


@router.post("/api/servers/{server_id}/message-owner")
async def send(server_id: int, body: OwnerMessageSend, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    server = await state.pool.fetchrow("SELECT * FROM servers WHERE server_id = $1", server_id)
    if server is None:
        raise not_found("That server")
    if not server["connected"] or not server["owner_id"]:
        raise ApiError(409, "NOT_CONNECTED", "The bot is no longer in that server.")
    contact = await state.pool.fetchrow("SELECT stopped, last_at > now() - interval '1 day' AS recent FROM owner_contacts WHERE owner_id = $1",
                                        server["owner_id"])
    if contact and contact["stopped"]:
        raise ApiError(409, "STOPPED", "This owner asked not to be messaged again.")
    if contact and contact["recent"]:
        raise ApiError(429, "RECENT", "This owner already got a message in the last 24 hours.")
    state.limiter.hit(f"owner-message:{actor.id}", 5, 3600)
    stored = await state.pool.fetchval("SELECT message FROM owner_message")
    try:
        reply = await state.bot.request("owner.message", {"guild_id": str(server_id), **_content(state, body.message or stored)}, 20)
    except BotOffline as exc:
        raise ApiError(503, "BOT_OFFLINE", f"{exc} Nothing was sent.") from None
    except BotTimeout:
        raise ApiError(504, "BOT_TIMEOUT", "The bot didn't answer in time, so it's unclear whether the message was sent.") from None
    error = reply.get("error")
    await _record(state, server_id, server["name"], server["owner_id"], error, actor)
    if error:
        raise ApiError(409, error["code"], error["message"])
    return {"ok": True}


async def _record(state: State, server_id: int, name: str, owner_id: int, error: dict[str, Any] | None, actor: Actor | None) -> None:
    if not error:
        await state.pool.execute("INSERT INTO owner_contacts (owner_id, last_at) VALUES ($1, now()) ON CONFLICT (owner_id) DO UPDATE SET last_at = now()",
                                 owner_id)
    await audit(state, "owner.message", "message", actor=actor, server_id=server_id, server_name=name, status="failed" if error else "completed",
                error_code=error["code"] if error else None, error_message=error["message"] if error else None,
                result=None if error else f"Front page link sent to the owner of {name}")


# --- for the bot ---

@router.post("/internal/bot/owner-message/claim", include_in_schema=False)
async def claim(body: dict = Depends(signed), state: State = Depends(get_state)):
    """The bot was just added somewhere. Says what to send, or nothing. Each owner gets this once, however many servers they have."""
    row = await state.pool.fetchrow("SELECT enabled, message FROM owner_message")
    if not row["enabled"] or not await state.pool.fetchval(
            "INSERT INTO owner_contacts (owner_id, last_at) VALUES ($1, now()) ON CONFLICT DO NOTHING RETURNING 1", int(body["owner_id"])):
        return {"send": None}
    return {"send": _content(state, row["message"])}


@router.post("/internal/bot/owner-message/result", include_in_schema=False)
async def result(body: dict = Depends(signed), state: State = Depends(get_state)):
    await _record(state, int(body["server_id"]), body["server_name"], int(body["owner_id"]), body.get("error"), None)
    return {"ok": True}


@router.post("/internal/bot/owner-message/stop", include_in_schema=False)
async def stop(body: dict = Depends(signed), state: State = Depends(get_state)):
    await state.pool.execute("INSERT INTO owner_contacts (owner_id, stopped) VALUES ($1, TRUE) ON CONFLICT (owner_id) DO UPDATE SET stopped = TRUE",
                             int(body["owner_id"]))
    return {"ok": True}
