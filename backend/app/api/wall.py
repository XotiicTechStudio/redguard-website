from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Response

from ..authentication.permissions import Actor
from ..authentication.sessions import require, scoped
from ..errors import ApiError, not_found
from ..models.requests import WallPropose, WallPublish
from ..services import wall
from ..services.audit import audit
from ..services.privacy import refuse_admin_names
from ..state import State, get_state

router = APIRouter(prefix="/api", tags=["wall"])


def _admin_row(r, can_publish: bool) -> dict:
    return {"can_publish": can_publish, "consent_basis": r["consent_basis"], **wall.public_entry(r), "server_id": str(r["server_id"]), "operation_id": str(r["operation_id"]),
            "status": r["status"], "content_hash": r["content_hash"], "consent_at": r["consent_at"].isoformat() if r["consent_at"] else None,
            "updated_at": r["updated_at"].isoformat()}


@router.get("/wall")
async def entries(actor: Actor = Depends(require("wall.manage")), state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT w.*, s.owner_id FROM wall_entries w JOIN servers s USING (server_id) "
                                  "WHERE $1::bigint[] IS NULL OR server_id = ANY($1) ORDER BY w.updated_at DESC", actor.scope)
    return [_admin_row(r, actor.is_owner or r["owner_id"] == actor.id) for r in rows]


@router.get("/servers/{server_id}/wall-events")
async def wall_events(server_id: int, _: Actor = Depends(scoped("wall.manage")), state: State = Depends(get_state)):
    """Real, finished operations that an entry can be based on."""
    rows = await state.pool.fetch(
        "SELECT operation_id, action_type, result, requested_at FROM activity_logs WHERE server_id = $1 AND status = 'completed' "
        "AND action_category IN ('server','channel','role','message','bot') ORDER BY requested_at DESC LIMIT 50", server_id)
    return [{"operation_id": str(r["operation_id"]), "action_type": r["action_type"], "result": r["result"],
             "requested_at": r["requested_at"].isoformat()} for r in rows]


@router.put("/servers/{server_id}/wall")
async def propose(server_id: int, body: WallPropose, actor: Actor = Depends(scoped("wall.manage")),
                  state: State = Depends(get_state)):
    server = await state.pool.fetchrow("SELECT * FROM servers WHERE server_id = $1 AND connected", server_id)
    if server is None:
        raise ApiError(409, "NOT_CONNECTED", "The bot must be in that server to add an entry.")
    await refuse_admin_names(state, body.reason)
    event_at = await state.pool.fetchval(
        "SELECT requested_at FROM activity_logs WHERE operation_id = $1 AND server_id = $2 AND status = 'completed'",
        body.operation_id, server_id)
    if event_at is None:
        raise ApiError(422, "NO_EVENT", "Choose a real, completed event from this server.")
    if body.image_id and not await state.pool.fetchval("SELECT 1 FROM media WHERE id = $1 AND purpose = 'wall'", body.image_id):
        raise ApiError(422, "MEDIA_EXPIRED", "That image is no longer available. Please upload it again.")
    digest = wall.content_hash(server_name=server["name"], reason=body.reason, event_at=event_at.isoformat(),
                               invite_url=body.invite_url, image_id=str(body.image_id) if body.image_id else None,
                               icon_url=server["icon_url"])
    async with state.pool.acquire() as conn, conn.transaction():
        # Any change needs fresh approval, so a published entry goes back to waiting.
        row = await conn.fetchrow(
            """INSERT INTO wall_entries (server_id, operation_id, server_name, reason, event_at, invite_url, image_id, content_hash, created_by)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               ON CONFLICT (server_id) DO UPDATE SET operation_id=$2, server_name=$3, reason=$4, event_at=$5, invite_url=$6,
                   image_id=$7, content_hash=$8, status='awaiting_consent', consent_by=NULL, updated_at=now()
               RETURNING *""",
            server_id, body.operation_id, server["name"], body.reason, event_at, body.invite_url, body.image_id, digest, actor.id)
        if body.image_id:
            await conn.execute("UPDATE media SET expires_at = NULL WHERE id = $1", body.image_id)
    await audit(state, "wall.propose", "system", actor=actor, server_id=server_id, resource_id=str(row["id"]),
                after={"reason": body.reason, "invite_url": body.invite_url}, result="Waiting for the server owner's approval")
    state.hub.to_public("wall")
    state.hub.to_admins("wall", server_id)
    return _admin_row(row, actor.is_owner or server["owner_id"] == actor.id)


@router.post("/servers/{server_id}/wall/publish")
async def publish(server_id: int, body: WallPublish, actor: Actor = Depends(scoped("wall.manage")), state: State = Depends(get_state)):
    return _admin_row(await wall.publish(state, server_id, actor, body.content_hash), True)


@router.delete("/servers/{server_id}/wall")
async def remove(server_id: int, actor: Actor = Depends(scoped("wall.manage")), state: State = Depends(get_state)):
    if not await wall.take_down(state, server_id):
        raise not_found("A public entry for that server")
    await audit(state, "wall.remove", "system", actor=actor, server_id=server_id, result="Entry removed from the public page")
    state.hub.to_public("wall")
    state.hub.to_admins("wall", server_id)
    return {"ok": True}


@router.get("/public/wall")
async def public_wall(state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT * FROM wall_entries WHERE status = 'published' ORDER BY event_at DESC LIMIT 60")
    stats = await state.pool.fetchrow("SELECT count(*) FILTER (WHERE status = 'published') AS on_wall, "
                                      "count(*) FILTER (WHERE consent_at IS NOT NULL) AS ever, min(consent_at) AS since FROM wall_entries")
    return {"entries": [wall.public_entry(r) for r in rows], "statistics": {
        "on_wall": stats["on_wall"], "ever_participated": stats["ever"],
        "since": stats["since"].date().isoformat() if stats["since"] else None}}


@router.get("/public/wall-image/{media_id}")
async def wall_image(media_id: UUID, state: State = Depends(get_state)):
    row = await state.pool.fetchrow(
        "SELECT m.mime, m.data FROM media m WHERE m.id = $1 AND EXISTS (SELECT 1 FROM wall_entries w "
        "WHERE w.status = 'published' AND (w.icon_id = m.id OR w.image_id = m.id))", media_id)
    if row is None:
        raise not_found("That image")
    return Response(row["data"], media_type=row["mime"], headers={"Cache-Control": "public, max-age=600"})
