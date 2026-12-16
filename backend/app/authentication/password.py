"""The long password of an account. Discord proves who you are, this proves that it's really you at the keyboard."""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import secrets

from ..errors import ApiError

MIN_LENGTH, MAX_LENGTH = 16, 200
_N, _R, _P = 2 ** 15, 8, 1                     # about 32 MB and 0.1 s per try
_busy = asyncio.Semaphore(2)                   # keeps memory bounded on a small instance


def _derive(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=256 * n * r, dklen=32)


async def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    async with _busy:
        key = await asyncio.to_thread(_derive, password, salt, _N, _R, _P)
    return f"scrypt${_N}${_R}${_P}${base64.b64encode(salt).decode()}${base64.b64encode(key).decode()}"


async def check_password(password: str, stored: str) -> bool:
    _, n, r, p, salt, key = stored.split("$")
    async with _busy:
        found = await asyncio.to_thread(_derive, password, base64.b64decode(salt), int(n), int(r), int(p))
    return hmac.compare_digest(found, base64.b64decode(key))


def require_strong(password: str, discord_id: int, username: str | None) -> None:
    lower = password.lower()
    problem = None
    if len(password) < MIN_LENGTH:
        problem = f"Use at least {MIN_LENGTH} characters. A few random words work well."
    elif len(set(lower)) < 7:
        problem = "That password repeats itself too much."
    elif str(discord_id) in password or (username and len(username) >= 4 and username.lower() in lower):
        problem = "Don't use your Discord name or ID in the password."
    if problem:
        raise ApiError(422, "WEAK_PASSWORD", problem)
