"""The Wall of Naughty. Nothing is public until the server's own owner approves that exact content in Discord."""
from __future__ import annotations

import hashlib
import json
import logging
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from ..errors import ApiError, not_found
from ..security.uploads import clean_image
from ..state import State
from .audit import audit

log = logging.getLogger("redguard.wall")


def content_hash(*, server_name: str, reason: str, event_at: str, invite_url: str | None, image_id: str | None,
                 icon_url: str | None) -> str:
    return hashlib.sha256(json.dumps([server_name, reason, event_at, invite_url, image_id, icon_url]).encode()).hexdigest()


def public_entry(r) -> dict:
    return {"id": str(r["id"]), "server_name": r["server_name"], "reason": r["reason"],
            "event_at": r["event_at"].date().isoformat(), "invite_url": r["invite_url"],
            "icon_url": f"/api/public/wall-image/{r['icon_id']}" if r["icon_id"] else None,
            "image_url": f"/api/public/wall-image/{r['image_id']}" if r["image_id"] else None}


async def _copy_icon(state: State, server_id: int) -> UUID | None:
    url = await state.pool.fetchval("SELECT icon_url FROM servers WHERE server_id = $1", server_id)
    if not url or urlsplit(url).hostname != "cdn.discordapp.com":
        return None
    try:
        reply = await state.http.get(url, timeout=8)
        reply.raise_for_status()
        image = await clean_image(reply.content, "icon.png", "wall")
    except (httpx.HTTPError, ApiError):
        log.warning("could not copy the icon of server %s", server_id)
        return None
    return await state.pool.fetchval(
        "INSERT INTO media (purpose, filename, mime, data, width, height, uploaded_by) VALUES ('wall',$1,$2,$3,$4,$5,0) RETURNING id",
        image.filename, image.mime, image.data, image.width, image.height)


async def decide(state: State, server_id: int, user_id: int, decision: str, seen_hash: str | None) -> dict:
    """Called by the bot after it verified the Discord interaction. The owner check is repeated here."""
    owner_id = await state.pool.fetchval("SELECT owner_id FROM servers WHERE server_id = $1", server_id)
    if owner_id != user_id:
        raise ApiError(403, "NOT_OWNER", "Only the owner of this Discord server can decide that.")
    row = await state.pool.fetchrow("SELECT * FROM wall_entries WHERE server_id = $1", server_id)
    if row is None:
        raise not_found("A Wall of Naughty entry for this server")
    if decision == "approve":
        if row["status"] != "awaiting_consent" or row["content_hash"] != seen_hash:
            raise ApiError(409, "CHANGED", "This entry changed since you looked at it. Please review it again.")
        icon_id = await _copy_icon(state, server_id)
        done = await state.pool.fetchrow(
            "UPDATE wall_entries SET status = 'published', consent_by = $2, consent_at = now(), icon_id = $3, updated_at = now() "
            "WHERE id = $1 AND status = 'awaiting_consent' AND content_hash = $4 RETURNING *", row["id"], user_id, icon_id, seen_hash)
        if done is None:
            raise ApiError(409, "CHANGED", "This entry changed since you looked at it. Please review it again.")
        result = "Server owner approved the public entry"
    elif decision == "decline":
        if row["status"] != "awaiting_consent":
            raise ApiError(409, "NOT_WAITING", "There is nothing waiting for approval.")
        await state.pool.execute("UPDATE wall_entries SET status = 'declined', updated_at = now() WHERE id = $1", row["id"])
        result = "Server owner declined the public entry"
    else:
        await take_down(state, server_id)
        result = "Server owner removed the entry from the public page"
    await audit(state, f"wall.{decision}", "system", administrator_id=user_id, server_id=server_id, resource_id=str(row["id"]),
                result=result)
    state.hub.to_public("wall")
    state.hub.to_admins("wall", server_id)
    return {"ok": True}


async def take_down(state: State, server_id: int) -> bool:
    """Hide the entry and delete its images."""
    async with state.pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow("SELECT id, icon_id, image_id, status FROM wall_entries WHERE server_id = $1 FOR UPDATE", server_id)
        if row is None or row["status"] == "removed":
            return False
        await conn.execute("UPDATE wall_entries SET status = 'removed', invite_url = NULL, icon_id = NULL, image_id = NULL, "
                           "updated_at = now() WHERE id = $1", row["id"])
        await conn.execute("DELETE FROM media WHERE id = ANY($1::uuid[])", [i for i in (row["icon_id"], row["image_id"]) if i])
    return True
