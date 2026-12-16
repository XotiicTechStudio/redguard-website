"""The command channel to the bot: an inbound signed WebSocket, or signed HTTPS when BOT_SERVICE_URL is set."""
from __future__ import annotations

import asyncio
import logging
import secrets
from typing import Any

import httpx
from fastapi import WebSocket, WebSocketDisconnect

from ..config import Settings
from ..errors import ApiError
from ..security.protocol import API_TO_BOT, BOT_TO_API, NonceCache, ProtocolError, seal, unseal

log = logging.getLogger("redguard.botlink")


class BotOffline(Exception):
    """The command was definitely not delivered."""


class BotTimeout(Exception):
    """The command may or may not have been delivered."""


class BotLink:
    def __init__(self, settings: Settings, http: httpx.AsyncClient, nonces: NonceCache) -> None:
        self._settings, self._http, self._nonces = settings, http, nonces
        self._socket: WebSocket | None = None
        self._waiting: dict[str, asyncio.Future[dict[str, Any]]] = {}

    @property
    def uses_https(self) -> bool:
        return bool(self._settings.bot_service_url)

    @property
    def socket_connected(self) -> bool:
        return self._socket is not None

    async def serve(self, socket: WebSocket) -> None:
        """Own one bot connection until it closes. A newer connection replaces an older one."""
        old, self._socket = self._socket, socket
        if old is not None:
            try:
                await old.close(4000, "replaced by a newer connection")
            except RuntimeError:
                pass
        try:
            while True:
                raw = await socket.receive_text()
                try:
                    envelope = unseal(self._settings.bot_secret, BOT_TO_API, raw, self._nonces)
                except ProtocolError as exc:
                    log.warning("dropped a bot message: %s", exc.code)
                    continue
                future = self._waiting.get(envelope.id)
                if envelope.type == "reply" and future and not future.done():
                    future.set_result(envelope.body)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            if self._socket is socket:
                self._socket = None
                for future in self._waiting.values():
                    if not future.done():
                        future.set_exception(BotTimeout("The bot connection dropped."))

    async def request(self, type_: str, body: dict[str, Any], timeout: float = 15) -> dict[str, Any]:
        request_id = secrets.token_urlsafe(12)
        sealed = seal(self._settings.bot_secret, API_TO_BOT, type_, body, request_id)
        if self.uses_https:
            return await self._over_https(sealed, request_id, timeout)
        socket = self._socket
        if socket is None:
            raise BotOffline("The bot is not connected.")
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._waiting[request_id] = future
        try:
            try:
                await socket.send_text(sealed)
            except (RuntimeError, WebSocketDisconnect):
                raise BotOffline("The bot is not connected.") from None
            return await asyncio.wait_for(future, timeout)
        except TimeoutError:
            raise BotTimeout("The bot did not answer in time.") from None
        finally:
            self._waiting.pop(request_id, None)

    async def _over_https(self, sealed: str, request_id: str, timeout: float) -> dict[str, Any]:
        url = self._settings.bot_service_url.rstrip("/") + "/v1/command"
        try:
            reply = await self._http.post(url, content=sealed.encode(), timeout=timeout,
                                          headers={"content-type": "application/json"})
        except (httpx.ConnectError, httpx.ConnectTimeout):
            raise BotOffline("The bot service could not be reached.") from None
        except httpx.HTTPError:
            raise BotTimeout("The bot service did not answer.") from None
        if reply.status_code != 200:
            raise BotOffline(f"The bot service refused the request (HTTP {reply.status_code}).")
        try:
            envelope = unseal(self._settings.bot_secret, BOT_TO_API, reply.text, self._nonces)
        except ProtocolError:
            raise BotTimeout("The bot service sent an unverifiable answer.") from None
        if envelope.type != "reply" or envelope.id != request_id:
            raise BotTimeout("The bot service answered a different request.")
        return envelope.body

    async def query(self, type_: str, body: dict[str, Any], timeout: float = 12) -> dict[str, Any]:
        """For read requests made by the dashboard: turns every failure into a clear API error."""
        try:
            reply = await self.request(type_, body, timeout)
        except BotOffline:
            raise ApiError(503, "BOT_OFFLINE", "The Discord bot is offline, so live server data isn't available.") from None
        except BotTimeout:
            raise ApiError(504, "BOT_TIMEOUT", "The Discord bot didn't answer in time. Try again in a moment.") from None
        if "error" in reply:
            error = reply["error"]
            raise ApiError(int(error.get("status", 400)), error["code"], error["message"])
        return reply["data"]
