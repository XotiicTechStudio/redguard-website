"""Owner-only: administrators, sessions and security signals."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends

from ..authentication.permissions import PERMISSIONS, Actor
from ..authentication.sessions import owner_only
from ..errors import ApiError, not_found
from ..models.requests import AdminCreate, AdminUpsert
from ..services.audit import LIST_COLUMNS, audit, public_row
from ..state import State, get_state

router = APIRouter(prefix="/api/owner", tags=["owner"], dependencies=[Depends(owner_only)])


def _admin(row, owner_id: int) -> dict:
    return {"id": str(row["discord_id"]), "username": row["username"], "avatar_url": row["avatar_url"],
            "is_owner": row["discord_id"] == owner_id, "password_set": row["password_hash"] is not None, "permissions": row["permissions"],
            "all_servers": row["all_servers"], "server_ids": [str(s) for s in row["server_ids"]], "active": row["active"],
            "created_at": row["created_at"].isoformat(),
            "last_login_at": row["last_login_at"].isoformat() if row["last_login_at"] else None,
            "sessions": row["sessions"]}


_SELECT = ("SELECT a.*, (SELECT count(*) FROM sessions s WHERE s.discord_id = a.discord_id AND s.expires_at > now()) "
           "AS sessions FROM admins a ")


def _access(body: AdminUpsert) -> dict:
    return {"permissions": body.permissions, "all_servers": body.all_servers,
            "server_ids": [str(s) for s in body.server_ids], "active": body.active}


@router.get("/admins")
async def list_admins(state: State = Depends(get_state)):
    rows = await state.pool.fetch(_SELECT + "ORDER BY a.created_at")
    return {"admins": [_admin(r, state.settings.owner_user_id) for r in rows],
            "permissions": [{"key": k, "label": v} for k, v in PERMISSIONS.items()]}


@router.post("/admins", status_code=201)
async def add_admin(body: AdminCreate, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    if body.discord_id == state.settings.owner_user_id:
        raise ApiError(409, "IS_OWNER", "That's you. The owner always has full access.")
    added = await state.pool.fetchval(
        "INSERT INTO admins (discord_id, permissions, all_servers, server_ids, active, added_by) VALUES ($1,$2,$3,$4,$5,$6) "
        "ON CONFLICT DO NOTHING RETURNING 1",
        body.discord_id, body.permissions, body.all_servers, body.server_ids, body.active, actor.id)
    if not added:
        raise ApiError(409, "EXISTS", "That Discord ID is already on the allowlist.")
    await audit(state, "admin.add", "administrator", actor=actor, resource_id=str(body.discord_id), after=_access(body),
                result="Added to the allowlist")
    return _admin(await state.pool.fetchrow(_SELECT + "WHERE a.discord_id = $1", body.discord_id), state.settings.owner_user_id)


async def _target(state: State, admin_id: int):
    if admin_id == state.settings.owner_user_id:
        raise ApiError(409, "IS_OWNER", "The owner's access can't be changed here.")
    row = await state.pool.fetchrow("SELECT * FROM admins WHERE discord_id = $1", admin_id)
    if row is None:
        raise not_found("That administrator")
    return row


@router.put("/admins/{admin_id}")
async def update_admin(admin_id: int, body: AdminUpsert, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    old = await _target(state, admin_id)
    await state.pool.execute("UPDATE admins SET permissions=$2, all_servers=$3, server_ids=$4, active=$5 WHERE discord_id=$1",
                             admin_id, body.permissions, body.all_servers, body.server_ids, body.active)
    if not body.active:
        await state.pool.execute("DELETE FROM sessions WHERE discord_id = $1", admin_id)
    await state.hub.drop_user(admin_id)       # the browser reconnects with its new permissions, or not at all
    before = {"permissions": old["permissions"], "all_servers": old["all_servers"],
              "server_ids": [str(s) for s in old["server_ids"]], "active": old["active"]}
    await audit(state, "admin.update", "administrator", actor=actor, resource_id=str(admin_id), resource_name=old["username"],
                before=before, after=_access(body), result="Access changed" if body.active else "Access suspended")
    return _admin(await state.pool.fetchrow(_SELECT + "WHERE a.discord_id = $1", admin_id), state.settings.owner_user_id)


@router.delete("/admins/{admin_id}")
async def remove_admin(admin_id: int, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    old = await _target(state, admin_id)
    await state.pool.execute("DELETE FROM admins WHERE discord_id = $1", admin_id)   # sessions go with it
    await state.hub.drop_user(admin_id)
    await audit(state, "admin.remove", "administrator", actor=actor, resource_id=str(admin_id), resource_name=old["username"],
                before={"permissions": old["permissions"]}, result="Removed from the allowlist and signed out")
    return {"ok": True}


@router.post("/admins/{admin_id}/reset-password")
async def reset_password(admin_id: int, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    """For a forgotten password. They choose a new one right after their next Discord sign-in."""
    old = await _target(state, admin_id)
    await state.pool.execute("UPDATE admins SET password_hash = NULL, password_set_at = NULL WHERE discord_id = $1", admin_id)
    await state.pool.execute("DELETE FROM sessions WHERE discord_id = $1", admin_id)
    await state.pool.execute("DELETE FROM login_tickets WHERE discord_id = $1", admin_id)
    await state.hub.drop_user(admin_id)
    await audit(state, "auth.password_reset", "security", actor=actor, resource_id=str(admin_id), resource_name=old["username"],
                result="Password removed and signed out")
    return {"ok": True}


@router.get("/sessions")
async def list_sessions(actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    rows = await state.pool.fetch(
        "SELECT s.public_id, s.token_hash, s.user_agent, s.created_at, s.last_seen_at, s.expires_at, a.discord_id, a.username "
        "FROM sessions s JOIN admins a USING (discord_id) WHERE s.expires_at > now() ORDER BY s.last_seen_at DESC LIMIT 200")
    return [{"id": str(r["public_id"]), "current": r["token_hash"] == actor.session_hash, "user_id": str(r["discord_id"]),
             "username": r["username"], "user_agent": r["user_agent"], "created_at": r["created_at"].isoformat(),
             "last_seen_at": r["last_seen_at"].isoformat(), "expires_at": r["expires_at"].isoformat()} for r in rows]


@router.delete("/sessions/{session_id}")
async def revoke_session(session_id: UUID, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    row = await state.pool.fetchrow("DELETE FROM sessions WHERE public_id = $1 RETURNING token_hash, discord_id", session_id)
    if row is None:
        raise not_found("That session")
    await state.hub.drop_sessions({row["token_hash"]})
    await audit(state, "auth.session_revoked", "security", actor=actor, resource_id=str(row["discord_id"]),
                result="Session revoked")
    return {"ok": True}


@router.get("/logins")
async def logins(state: State = Depends(get_state)):
    rows = await state.pool.fetch(f"SELECT {LIST_COLUMNS} FROM activity_logs WHERE action_type IN "
                                  "('auth.login','auth.logout') ORDER BY requested_at DESC LIMIT 100")
    return [public_row(r) for r in rows]


@router.get("/security-events")
async def security_events(state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT id, kind, client_hash, detail, created_at FROM security_events "
                                  "ORDER BY created_at DESC LIMIT 200")
    return {"retention_days": state.settings.security_log_days,
            "events": [{"id": str(r["id"]), "kind": r["kind"], "client": (r["client_hash"] or "")[:10],
                        "detail": r["detail"], "created_at": r["created_at"].isoformat()} for r in rows]}
