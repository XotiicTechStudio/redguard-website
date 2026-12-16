"""Sign-in in three steps: type your ID, prove on Discord that it's yours, then enter the account's long password.

The password comes last on purpose: only someone who already controls the Discord account gets to guess."""
from __future__ import annotations

import base64
import hashlib
import logging
from datetime import timedelta
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse

from ..errors import ApiError
from ..models.requests import LoginStart, Password, PasswordChange
from ..security.crypto import client_hash, new_token, token_hash
from ..security.events import record_security_event
from ..services.audit import audit
from ..state import State, get_state
from .password import MIN_LENGTH, check_password, hash_password, require_strong
from .permissions import PERMISSIONS, Actor
from .sessions import check_origin, cookie_name, create_session, current_actor

log = logging.getLogger("redguard.auth")
router = APIRouter(prefix="/api/auth", tags=["authentication"])


def _state_cookie(state: State) -> str:
    return "__Host-redguard-login" if state.settings.secure_cookies else "redguard_login_dev"


def _ticket_cookie(state: State) -> str:
    return "__Host-redguard-ticket" if state.settings.secure_cookies else "redguard_ticket_dev"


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
    token = new_token()
    await state.pool.execute("DELETE FROM login_tickets WHERE expires_at < now() OR discord_id = $1", user_id)
    await state.pool.execute("INSERT INTO login_tickets (token_hash, discord_id, expires_at) VALUES ($1, $2, now() + interval '10 minutes')",
                             token_hash(token), user_id)
    reply = finish("/login?step=password")
    reply.set_cookie(_ticket_cookie(state), token, max_age=600, path="/", httponly=True,
                     secure=state.settings.secure_cookies, samesite="strict")
    return reply


async def _ticket(request: Request, state: State = Depends(get_state)):
    token = request.cookies.get(_ticket_cookie(state), "")
    row = None
    if token and len(token) <= 100:
        row = await state.pool.fetchrow(
            "SELECT t.token_hash, a.discord_id, a.username, a.avatar_url, a.password_hash FROM login_tickets t "
            "JOIN admins a USING (discord_id) WHERE t.token_hash = $1 AND t.expires_at > now() AND (a.active OR a.discord_id = $2)",
            token_hash(token), state.settings.owner_user_id)
    if row is None:
        raise ApiError(401, "NO_TICKET", "That sign-in took too long. Please start again.")
    return row


@router.get("/ticket")
async def ticket(row=Depends(_ticket)):
    """What the password screen needs to know. Only reachable after Discord confirmed the account."""
    return {"username": row["username"], "avatar_url": row["avatar_url"], "first_time": row["password_hash"] is None,
            "min_length": MIN_LENGTH}


async def _verify(state: State, request: Request, discord_id: int, username: str | None, password: str, stored: str) -> None:
    """Five wrong tries in 15 minutes lock the account's password for the rest of that time."""
    key = f"password:{discord_id}"
    state.limiter.hit(key, 5, 900)
    if await check_password(password, stored):
        state.limiter.clear(key)
        return
    await record_security_event(state, "wrong_password", client_hash(state.settings, request), {"account": str(discord_id)})
    await audit(state, "auth.login", "security", status="failed", error_code="WRONG_PASSWORD", error_message="Wrong password.",
                administrator_id=discord_id, administrator_name=username)
    raise ApiError(403, "WRONG_PASSWORD", "That password is wrong.")


@router.post("/password")
async def password(body: Password, request: Request, response: Response, row=Depends(_ticket), state: State = Depends(get_state)):
    check_origin(state, request)
    secret, user_id, stored = body.password.get_secret_value(), row["discord_id"], row["password_hash"]
    if stored is None:
        require_strong(secret, user_id, row["username"])
        if not await state.pool.fetchval("UPDATE admins SET password_hash = $2, password_set_at = now() "
                                         "WHERE discord_id = $1 AND password_hash IS NULL RETURNING 1", user_id, await hash_password(secret)):
            raise ApiError(409, "PASSWORD_EXISTS", "A password was just set for this account. Please sign in again.")
        await audit(state, "auth.password_set", "security", administrator_id=user_id, administrator_name=row["username"], result="Password set")
    else:
        await _verify(state, request, user_id, row["username"], secret, stored)
    if not await state.pool.fetchval("DELETE FROM login_tickets WHERE token_hash = $1 RETURNING 1", row["token_hash"]):
        raise ApiError(401, "NO_TICKET", "That sign-in was already used. Please start again.")
    response.delete_cookie(_ticket_cookie(state), path="/", secure=state.settings.secure_cookies, httponly=True, samesite="strict")
    await create_session(state, response, user_id, request.headers.get("user-agent", ""))
    await audit(state, "auth.login", "security", administrator_id=user_id, administrator_name=row["username"],
                result="Signed in with Discord and password")
    return {"ok": True}


@router.post("/change-password")
async def change_password(body: PasswordChange, request: Request, actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    stored = await state.pool.fetchval("SELECT password_hash FROM admins WHERE discord_id = $1", actor.id)
    if stored:
        await _verify(state, request, actor.id, actor.username, body.current.get_secret_value(), stored)
    secret = body.password.get_secret_value()
    require_strong(secret, actor.id, actor.username)
    await state.pool.execute("UPDATE admins SET password_hash = $2, password_set_at = now() WHERE discord_id = $1",
                             actor.id, await hash_password(secret))
    gone = await state.pool.fetch("DELETE FROM sessions WHERE discord_id = $1 AND token_hash <> $2 RETURNING token_hash",
                                  actor.id, actor.session_hash)
    await state.hub.drop_sessions({r["token_hash"] for r in gone})
    await audit(state, "auth.password_set", "security", actor=actor, result="Password changed. Every other session was signed out.")
    return {"ok": True}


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
