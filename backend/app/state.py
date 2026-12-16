"""Everything a request handler needs, in one typed place."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import asyncpg
import httpx
from fastapi import Request

from .config import Settings
from .security.protocol import NonceCache
from .security.rate_limit import RateLimiter

if TYPE_CHECKING:
    from .services.botlink import BotLink
    from .websocket.hub import Hub


@dataclass
class State:
    settings: Settings
    pool: asyncpg.Pool
    http: httpx.AsyncClient
    hub: "Hub"
    bot: "BotLink"
    limiter: RateLimiter = field(default_factory=RateLimiter)
    nonces: NonceCache = field(default_factory=NonceCache)


def get_state(request: Request) -> State:
    return request.app.state.redguard
