"""Live updates to browsers. Each client only receives what it is allowed to read."""
from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from ..authentication.permissions import Actor
from ..services.audit import OWNER_ONLY_CATEGORIES

QUEUE_LIMIT = 200


@dataclass(eq=False)
class Client:
    socket: WebSocket
    actor: Actor | None            # None = public visitor
    queue: asyncio.Queue[str | None] = field(default_factory=lambda: asyncio.Queue(QUEUE_LIMIT))

    def push(self, text: str | None) -> None:
        try:
            self.queue.put_nowait(text)
        except asyncio.QueueFull:    # a stalled browser: drop it, it will reconnect and refetch
            while not self.queue.empty():
                self.queue.get_nowait()
            self.queue.put_nowait(None)


class Hub:
    MAX_PUBLIC = 500

    def __init__(self) -> None:
        self.admins: set[Client] = set()
        self.public: set[Client] = set()

    async def activity(self, entry: dict[str, Any]) -> None:
        text = json.dumps({"type": "activity", "entry": entry})
        server_id = int(entry["server_id"]) if entry.get("server_id") else None
        for client in self.admins:
            actor = client.actor
            assert actor is not None
            if can_read(actor, entry["action_category"], server_id):
                client.push(text)

    def to_admins(self, type_: str, server_id: int | None = None, /, **data: Any) -> None:
        text = json.dumps({"type": type_, **data}, default=str)
        for client in self.admins:
            if server_id is None or (client.actor and client.actor.in_scope(server_id)):
                client.push(text)

    def to_public(self, type_: str) -> None:
        text = json.dumps({"type": type_})
        for client in self.public:
            client.push(text)

    async def drop_sessions(self, hashes: set[bytes]) -> None:
        for client in self.admins:
            if client.actor and client.actor.session_hash in hashes:
                client.push(None)

    async def drop_user(self, discord_id: int) -> None:
        for client in self.admins:
            if client.actor and client.actor.id == discord_id:
                client.push(None)


def can_read(actor: Actor, category: str, server_id: int | None) -> bool:
    if actor.is_owner:
        return True
    if not actor.can("logs.view") or category in OWNER_ONLY_CATEGORIES:
        return False
    return server_id is None or actor.in_scope(server_id)
