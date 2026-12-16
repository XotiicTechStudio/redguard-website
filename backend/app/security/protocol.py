"""REDGUARD service protocol v1.

Signed, replay-protected messaging between the Render backend and the Discloud bot.
This file is shared: render-app and discloud-bot each carry an identical copy
(a test fails if they drift apart). See docs/API_CONTRACT.md.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

VERSION = 1
MAX_SKEW_SECONDS = 60
MAX_BODY_BYTES = 4 * 1024 * 1024

# Each direction signs with its own derived key, so a captured message can never
# be reflected back at the service that produced it.
BOT_TO_API = "bot->api"
API_TO_BOT = "api->bot"

HEADER_TIMESTAMP = "X-Redguard-Timestamp"
HEADER_NONCE = "X-Redguard-Nonce"
HEADER_SIGNATURE = "X-Redguard-Signature"


class ProtocolError(Exception):
    """The message is not authentic, not fresh, or not well formed."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class NonceCache:
    """Remembers recently seen nonces. Bounded: refuses new work rather than forgetting."""

    def __init__(self, ttl: float = MAX_SKEW_SECONDS * 2 + 5, max_size: int = 50_000) -> None:
        self._ttl = ttl
        self._max = max_size
        self._seen: OrderedDict[str, float] = OrderedDict()

    def check_and_store(self, nonce: str, now: float | None = None) -> None:
        now = time.time() if now is None else now
        while self._seen:
            _, expires = next(iter(self._seen.items()))
            if expires > now:
                break
            self._seen.popitem(last=False)
        if nonce in self._seen:
            raise ProtocolError("replayed", "This message was already received.")
        if len(self._seen) >= self._max:
            raise ProtocolError("nonce_overflow", "Too many signed messages in the replay window.")
        self._seen[nonce] = now + self._ttl


def _key(secret: str, direction: str) -> bytes:
    if len(secret) < 32:
        raise ValueError("BOT_SERVICE_SECRET must be at least 32 characters long")
    return hmac.new(secret.encode(), f"redguard/v{VERSION}/{direction}".encode(), hashlib.sha256).digest()


def _mac(secret: str, direction: str, *parts: str) -> str:
    # Parts never contain newlines except the caller-controlled path, which we reject.
    if any("\n" in part for part in parts):
        raise ProtocolError("malformed", "Signed parts may not contain newlines.")
    return hmac.new(_key(secret, direction), "\n".join(parts).encode(), hashlib.sha256).hexdigest()


def _digest(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def _check_fresh(timestamp: str, now: float) -> None:
    try:
        sent = int(timestamp)
    except (TypeError, ValueError):
        raise ProtocolError("malformed", "Bad timestamp.") from None
    if abs(now - sent) > MAX_SKEW_SECONDS:
        raise ProtocolError("stale", "Timestamp is outside the accepted window.")


# --- HTTP requests -----------------------------------------------------------

def sign_request(secret: str, direction: str, method: str, path: str, body: bytes = b"") -> dict[str, str]:
    timestamp, nonce = str(int(time.time())), secrets.token_urlsafe(18)
    signature = _mac(secret, direction, "http", timestamp, nonce, method.upper(), path, _digest(body))
    return {HEADER_TIMESTAMP: timestamp, HEADER_NONCE: nonce, HEADER_SIGNATURE: signature}


def verify_request(secret: str, direction: str, method: str, path: str, headers: Any, body: bytes,
                   nonces: NonceCache, now: float | None = None) -> None:
    now = time.time() if now is None else now
    timestamp = headers.get(HEADER_TIMESTAMP) or ""
    nonce = headers.get(HEADER_NONCE) or ""
    signature = headers.get(HEADER_SIGNATURE) or ""
    if not (timestamp and signature and 16 <= len(nonce) <= 64):
        raise ProtocolError("unsigned", "Signature headers are missing.")
    expected = _mac(secret, direction, "http", timestamp, nonce, method.upper(), path, _digest(body))
    if not hmac.compare_digest(expected, signature):
        raise ProtocolError("bad_signature", "Signature does not match.")
    _check_fresh(timestamp, now)
    nonces.check_and_store(nonce, now)


# --- Sealed envelopes (commands and replies, over WebSocket or HTTPS) ---------

@dataclass(slots=True)
class Envelope:
    type: str
    id: str
    body: dict[str, Any]


def seal(secret: str, direction: str, type_: str, body: dict[str, Any], id_: str | None = None) -> str:
    id_ = id_ or secrets.token_urlsafe(12)
    timestamp, nonce = str(int(time.time())), secrets.token_urlsafe(18)
    # The body travels as a string so both sides sign exactly the same bytes.
    raw = json.dumps(body, separators=(",", ":"), ensure_ascii=False)
    signature = _mac(secret, direction, "envelope", timestamp, nonce, type_, id_, _digest(raw.encode()))
    return json.dumps({"v": VERSION, "ts": timestamp, "nonce": nonce, "type": type_, "id": id_,
                       "body": raw, "sig": signature}, separators=(",", ":"), ensure_ascii=False)


def unseal(secret: str, direction: str, raw: str | bytes, nonces: NonceCache, now: float | None = None) -> Envelope:
    now = time.time() if now is None else now
    if len(raw) > MAX_BODY_BYTES * 2:
        raise ProtocolError("too_large", "Message is too large.")
    try:
        data = json.loads(raw)
        version = data["v"]
        timestamp, nonce, type_, id_, body, sig = (data[k] for k in ("ts", "nonce", "type", "id", "body", "sig"))
        if not all(isinstance(v, str) for v in (timestamp, nonce, type_, id_, body, sig)):
            raise TypeError
    except (ValueError, KeyError, TypeError):
        raise ProtocolError("malformed", "Envelope is not valid.") from None
    if version != VERSION:
        raise ProtocolError("version", "Unsupported protocol version.")
    if not 16 <= len(nonce) <= 64:
        raise ProtocolError("malformed", "Bad nonce.")
    expected = _mac(secret, direction, "envelope", timestamp, nonce, type_, id_, _digest(body.encode()))
    if not hmac.compare_digest(expected, sig):
        raise ProtocolError("bad_signature", "Signature does not match.")
    _check_fresh(timestamp, now)
    nonces.check_and_store(nonce, now)
    parsed = json.loads(body)
    if not isinstance(parsed, dict):
        raise ProtocolError("malformed", "Envelope body must be an object.")
    return Envelope(type_, id_, parsed)
