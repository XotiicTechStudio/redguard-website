"""Discord OAuth2 sign-in. A typed ID only says who you claim to be; Discord proves it."""
from __future__ import annotations

import base64
import hashlib
import logging
from datetime import timedelta
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse

from ..models.requests import LoginStart
from ..security.crypto import client_hash, new_token, token_hash
from ..security.events import record_security_event
from ..services.audit import audit
from ..state import State, get_state
from .permissions import PERMISSIONS, Actor
from .sessions import check_origin, cookie_name, create_session, current_actor

log = logging.getLogger("redguard.auth")
router = APIRouter(prefix="/api/auth", tags=["authentication"])


def _state_cookie(state: State) -> str:
    return "__Host-redguard-login" if state.settings.secure_cookies else "redguard_login_dev"


def _avatar(user: dict) -> str | None:
    if not user.get("avatar"):
        return None
    return f"https://cdn.discordapp.com/avatars/{user['id']}/{user['avatar']}.webp?size=128"


@router.post("/start")
async def start(body: LoginStart, request: Request, response: Response, state: State = Depends(get_state)):
    check_origin(state, request)
    client = client_hash(state.settings, request)
    state.limiter.hit(f"login:{client}", 8, 600)
    # The answer is the same for every ID, so this form can't be used to discover who is an administrator.
    login_state, verifier = new_token(), new_token() + new_token()
    await state.pool.execute("DELETE FROM oauth_states WHERE expires_at < now()")
    await state.pool.execute("INSERT INTO oauth_states (state_hash, claimed_id, verifier, expires_at) "
                             "VALUES ($1, $2, $3, now() + $4::interval)",
                             token_hash(login_state), body.discord_id, verifier, timedelta(minutes=10))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    # Lax, because the browser comes back from discord.com with a top-level navigation.
    response.set_cookie(_state_cookie(state), login_state, max_age=600, path="/", httponly=True,
                        secure=state.settings.secure_cookies, samesite="lax")
    return {"url": state.settings.discord_authorize_url + "?" + urlencode({
        "response_type": "code", "client_id": state.settings.discord_client_id, "scope": "identify",
        "redirect_uri": state.settings.discord_oauth_redirect_uri, "state": login_state,
        "code_challenge": challenge, "code_challenge_method": "S256"})}


async def _fetch_identity(state: State, code: str, verifier: str) -> dict:
    s = state.settings
    auth = (s.discord_client_id, s.discord_client_secret.get_secret_value())
    reply = await state.http.post(f"{s.discord_api_base}/oauth2/token", auth=auth, data={
        "grant_type": "authorization_code", "code": code, "code_verifier": verifier,
        "redirect_uri": s.discord_oauth_redirect_uri})
    reply.raise_for_status()
    token = reply.json()["access_token"]
    me = await state.http.get(f"{s.discord_api_base}/users/@me", headers={"Authorization": f"Bearer {token}"})
    me.raise_for_status()
    try:  # only the identity was needed, so don't leave a live token behind
        await state.http.post(f"{s.discord_api_base}/oauth2/token/revoke", auth=auth, data={"token": token})
    except httpx.HTTPError:
        log.warning("could not revoke the one-time OAuth token")
    return me.json()


@router.get("/callback")
async def callback(request: Request, code: str = "", error: str = "", state: State = Depends(get_state)):
    login_state = request.query_params.get("state", "")
    client = client_hash(state.settings, request)
    state.limiter.hit(f"callback:{client}", 15, 600)

    def finish(url: str) -> RedirectResponse:
        reply = RedirectResponse(url, status_code=303)
        reply.delete_cookie(_state_cookie(state), path="/", secure=state.settings.secure_cookies, httponly=True)
        return reply

    async def failed(reason: str, message: str, user: dict | None = None) -> Response:
        await record_security_event(state, "login_failed", client, {"reason": reason})
        await audit(state, "auth.login", "security", status="failed", error_code=reason.upper(), error_message=message,
                    administrator_id=int(user["id"]) if user else None,
                    administrator_name=user.get("username") if user else None)
        count = await state.pool.fetchval(
            "SELECT count(*) FROM security_events WHERE kind = 'login_failed' AND client_hash = $1 "
            "AND created_at > now() - interval '15 minutes'", client)
        if count == 5:
            await record_security_event(state, "repeated_login_failures", client, {"count": count})
        return finish(f"/login?error={reason}")

    cookie = request.cookies.get(_state_cookie(state), "")
    row = None
    if login_state and cookie == login_state:   # binds the callback to the browser that started it
        row = await state.pool.fetchrow("DELETE FROM oauth_states WHERE state_hash = $1 AND expires_at > now() "
                                        "RETURNING claimed_id, verifier", token_hash(login_state))
    if row is None:
        return await failed("expired", "Login state was missing, expired or already used.")
    if error or not code:
        return finish("/login?error=cancelled")
    try:
        user = await _fetch_identity(state, code, row["verifier"])
        user_id = int(user["id"])
    except (httpx.HTTPError, KeyError, ValueError):
        return await failed("discord", "Discord did not confirm this login.")

    if user_id != row["claimed_id"]:
        return await failed("mismatch", "The Discord account didn't match the ID that was entered.", user)
    if user_id != state.settings.owner_user_id and not await state.pool.fetchval(
            "SELECT active FROM admins WHERE discord_id = $1", user_id):
        return await failed("denied", "This Discord account is not on the allowlist.", user)
    if state.settings.require_discord_2fa and not user.get("mfa_enabled"):
        return await failed("needs_2fa", "Two-factor authentication is off on this Discord account.", user)

    name = user.get("global_name") or user.get("username") or str(user_id)
    await state.pool.execute(
        """INSERT INTO admins (discord_id, username, avatar_url, last_login_at) VALUES ($1, $2, $3, now())
           ON CONFLICT (discord_id) DO UPDATE SET username = $2, avatar_url = $3, last_login_at = now()""",
        user_id, name, _avatar(user))
    reply = finish("/admin")
    await create_session(state, reply, user_id, request.headers.get("user-agent", ""))
    await audit(state, "auth.login", "security", administrator_id=user_id, administrator_name=name,
                result="Signed in with Discord")
    return reply


@router.get("/me")
async def me(actor: Actor = Depends(current_actor)):
    return {"id": str(actor.id), "username": actor.username, "avatar_url": actor.avatar_url,
            "is_owner": actor.is_owner, "csrf_token": actor.csrf_token,
            "permissions": sorted(PERMISSIONS if actor.is_owner else actor.permissions)}


@router.post("/logout")
async def logout(response: Response, actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    await state.pool.execute("DELETE FROM sessions WHERE token_hash = $1", actor.session_hash)
    await state.hub.drop_sessions({actor.session_hash})
    response.delete_cookie(cookie_name(state), path="/", secure=state.settings.secure_cookies, httponly=True,
                           samesite="strict")
    await audit(state, "auth.logout", "security", actor=actor, result="Signed out")
    return {"ok": True}
