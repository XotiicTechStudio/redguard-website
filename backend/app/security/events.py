from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..state import State

log = logging.getLogger("redguard.security")


async def record_security_event(state: "State", kind: str, client: str | None, detail: dict[str, Any] | None = None) -> None:
    """Short-lived signal, visible to the owner only and purged after security_log_days."""
    try:
        await state.pool.execute("INSERT INTO security_events (kind, client_hash, detail) VALUES ($1, $2, $3)",
                                 kind, client, detail or {})
    except Exception:  # monitoring must not take the site down, but its failure must be visible
        log.exception("could not store security event %s", kind)
