from __future__ import annotations

import hashlib
import hmac
import secrets

from starlette.requests import HTTPConnection

from ..config import Settings


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def keyed_hash(settings: Settings, purpose: str, value: str) -> bytes:
    key = settings.session_secret.get_secret_value().encode()
    return hmac.new(key, f"{purpose}\n{value}".encode(), hashlib.sha256).digest()


def client_ip(settings: Settings, conn: HTTPConnection) -> str:
    """The address, used only in memory. Anything stored goes through client_hash()."""
    if settings.client_ip_header:
        value = conn.headers.get(settings.client_ip_header, "")
        if value:
            return value.split(",")[0].strip()[:64]
    return conn.client.host if conn.client else "unknown"


def client_hash(settings: Settings, conn: HTTPConnection) -> str:
    return keyed_hash(settings, "client", client_ip(settings, conn)).hex()[:24]
