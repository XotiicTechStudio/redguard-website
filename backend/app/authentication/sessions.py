from __future__ import annotations

import hmac
from datetime import timedelta

from fastapi import Depends, Request, Response
from starlette.requests import HTTPConnection

from ..errors import ApiError, forbidden
from ..security.crypto import new_token, token_hash
from ..services.audit import audit
from ..state import State, get_state
from .permissions import Actor

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def cookie_name(state: State) -> str:
    # __Host- cookies are pinned to this exact host and require Secure.
    return "__Host-redguard" if state.settings.secure_cookies else "redguard_dev"


async def create_session(state: State, response: Response, discord_id: int, user_agent: str) -> None:
    token = new_token()
    hours = state.settings.session_hours
    await state.pool.execute(
        "INSERT INTO sessions (token_hash, discord_id, csrf_token, user_agent, expires_at) "
        "VALUES ($1, $2, $3, $4, now() + $5)",
        token_hash(token), discord_id, new_token(), user_agent[:200], timedelta(hours=hours))
    response.set_cookie(cookie_name(state), token, max_age=hours * 3600, path="/", httponly=True,
                        secure=state.settings.secure_cookies, samesite="strict")


async def load_actor(state: State, conn: HTTPConnection) -> Actor | None:
    token = conn.cookies.get(cookie_name(state))
    if not token or len(token) > 100:
        return None
    row = await state.pool.fetchrow(
        """SELECT s.csrf_token, s.last_seen_at < now() - interval '1 minute' AS stale,
                  a.discord_id, a.username, a.avatar_url, a.permissions, a.all_servers, a.server_ids, a.active
           FROM sessions s JOIN admins a USING (discord_id)
           WHERE s.token_hash = $1 AND s.expires_at > now() AND s.last_seen_at > now() - $2::interval""",
        token_hash(token), timedelta(minutes=state.settings.session_idle_minutes))
    if row is None:
        return None
    owner = row["discord_id"] == state.settings.owner_user_id
    if not owner and not row["active"]:
        return None
    if row["stale"]:
        await state.pool.execute("UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1", token_hash(token))
    return Actor(id=row["discord_id"], username=row["username"] or str(row["discord_id"]),
                 avatar_url=row["avatar_url"], is_owner=owner, csrf_token=row["csrf_token"],
                 session_hash=token_hash(token), permissions=frozenset(row["permissions"]),
                 all_servers=row["all_servers"], server_ids=frozenset(row["server_ids"]))


def check_origin(state: State, conn: HTTPConnection) -> None:
    if conn.headers.get("origin") != state.settings.origin:
        raise ApiError(403, "BAD_ORIGIN", "This request came from an unexpected website.")


async def current_actor(request: Request, state: State = Depends(get_state)) -> Actor:
    actor = await load_actor(state, request)
    if actor is None:
        raise ApiError(401, "SIGNED_OUT", "Please sign in.")
    if request.method not in SAFE_METHODS:
        check_origin(state, request)
        if not hmac.compare_digest(request.headers.get("x-csrf-token", ""), actor.csrf_token):
            raise ApiError(403, "BAD_CSRF", "Your session token didn't match. Reload the page and try again.")
    return actor


async def deny(state: State, actor: Actor, what: str, server_id: int | None = None) -> ApiError:
    """Record an access-denied event (at most 10 a minute per person) and return the error to raise."""
    try:
        state.limiter.hit(f"denied:{actor.id}", 10, 60)
        await audit(state, "auth.access_denied", "security", actor=actor, status="rejected", server_id=server_id,
                    error_code="FORBIDDEN", error_message=what)
    except ApiError:
        pass
    return forbidden()


def require(permission: str):
    async def dependency(actor: Actor = Depends(current_actor), state: State = Depends(get_state)) -> Actor:
        if not actor.can(permission):
            raise await deny(state, actor, f"Missing permission: {permission}")
        return actor
    return dependency


async def owner_only(actor: Actor = Depends(current_actor), state: State = Depends(get_state)) -> Actor:
    if not actor.is_owner:
        raise await deny(state, actor, "Owner-only area")
    return actor


async def check_scope(state: State, actor: Actor, server_id: int, permission: str | None = None) -> None:
    if not actor.in_scope(server_id):
        raise await deny(state, actor, "Server is outside this administrator's access", server_id)
    if permission and not actor.can(permission):
        raise await deny(state, actor, f"Missing permission: {permission}", server_id)


def scoped(permission: str | None = None):
    """For /servers/{server_id}/...: checks server scope first, then the permission."""
    async def dependency(server_id: int, actor: Actor = Depends(current_actor),
                         state: State = Depends(get_state)) -> Actor:
        await check_scope(state, actor, server_id, permission)
        return actor
    return dependency
