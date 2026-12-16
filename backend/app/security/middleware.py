"""Security headers, request size cap and global request limits (pure ASGI, so WebSockets stay fast)."""
from __future__ import annotations

import json

from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import HTTPConnection

from ..errors import ApiError
from .crypto import client_hash
from .events import record_security_event

CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",       # Framer Motion animates through inline styles
    "img-src 'self' data: blob: https://cdn.discordapp.com https://media.discordapp.net",
    "font-src 'self'",
    "media-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])


class SecurityMiddleware:
    MAX_BODY = 9 * 1024 * 1024

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path: str = scope["path"]
        headers = Headers(scope=scope)

        async def send_with_headers(message) -> None:
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                out["Content-Security-Policy"] = CSP
                out["X-Content-Type-Options"] = "nosniff"
                out["Referrer-Policy"] = "same-origin"
                out["X-Frame-Options"] = "DENY"
                out["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
                out["Cross-Origin-Opener-Policy"] = "same-origin"
                if scope.get("scheme") == "https" or headers.get("x-forwarded-proto") == "https":
                    out["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
                if path.startswith(("/api", "/internal")) and "cache-control" not in out:
                    out["Cache-Control"] = "no-store"
            await send(message)

        if path.startswith("/api"):
            state = scope["app"].state.redguard
            client = client_hash(state.settings, HTTPConnection(scope))
            try:
                state.limiter.hit(f"global:{client}", 300, 60)
            except ApiError as exc:
                try:  # at most one log line per client per 10 minutes
                    state.limiter.hit(f"global-log:{client}", 1, 600)
                    await record_security_event(state, "abusive_requests", client, {"path": path[:200]})
                except ApiError:
                    pass
                return await _reply(send_with_headers, 429, exc.code, exc.message,
                                    {"retry-after": str(exc.retry_after)})

        length = headers.get("content-length")
        if length and length.isdigit() and int(length) > self.MAX_BODY:
            return await _reply(send_with_headers, 413, "TOO_LARGE", "That upload is too large.")

        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.MAX_BODY:
                    raise ApiError(413, "TOO_LARGE", "That upload is too large.")
            return message

        await self.app(scope, limited_receive, send_with_headers)


async def _reply(send, status: int, code: str, message: str, extra: dict[str, str] | None = None) -> None:
    body = json.dumps({"error": {"code": code, "message": message}}).encode()
    headers = {"content-type": "application/json", "content-length": str(len(body)), **(extra or {})}
    await send({"type": "http.response.start", "status": status,
                "headers": [(k.encode(), v.encode()) for k, v in headers.items()]})
    await send({"type": "http.response.body", "body": body})
