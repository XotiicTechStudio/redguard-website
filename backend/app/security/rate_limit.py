"""In-memory sliding-window limiter. One web instance, so no shared store is needed."""
from __future__ import annotations

import math
import time
from collections import deque

from ..errors import ApiError


class RateLimiter:
    def __init__(self, max_keys: int = 20_000) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._max_keys = max_keys

    def hit(self, key: str, limit: int, window: float) -> None:
        """Record one attempt, or raise 429 without recording when the limit is reached."""
        now = time.monotonic()
        hits = self._hits.setdefault(key, deque())
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            raise ApiError(429, "RATE_LIMITED", "Too many requests. Please slow down.",
                           retry_after=max(1, math.ceil(hits[0] + window - now)))
        hits.append(now)
        if len(self._hits) > self._max_keys:
            self.prune()

    def clear(self, key: str) -> None:
        self._hits.pop(key, None)

    def prune(self, idle: float = 86_400) -> None:
        cutoff = time.monotonic() - idle
        for key in [k for k, v in self._hits.items() if not v or v[-1] < cutoff]:
            del self._hits[key]
        while len(self._hits) > self._max_keys:
            self._hits.pop(next(iter(self._hits)))
