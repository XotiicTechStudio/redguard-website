"""What an administrator may do in REDGUARD. Discord's own permissions are checked as well, by the bot."""
from __future__ import annotations

from dataclasses import dataclass, field

PERMISSIONS: dict[str, str] = {
    "server.settings": "Change server name, icon and settings",
    "channels.manage": "Create, edit, move and reorder channels",
    "channels.delete": "Delete selected channels",
    "roles.manage": "Create, edit and reorder roles",
    "roles.delete": "Delete selected roles",
    "messages.send": "Send and schedule messages",
    "invites.manage": "Create and revoke invitations",
    "backups.create": "Create, view and download backups",
    "backups.restore": "Restore backups",
    "logs.view": "View activity history",
    "logs.export": "Export activity history",
    "reviews.moderate": "Moderate public reviews",
    "wall.manage": "Propose Wall of Naughty entries",
}


@dataclass(slots=True)
class Actor:
    id: int
    username: str
    avatar_url: str | None
    is_owner: bool
    csrf_token: str
    session_hash: bytes
    permissions: frozenset[str] = field(default_factory=frozenset)
    all_servers: bool = False
    server_ids: frozenset[int] = field(default_factory=frozenset)

    def can(self, permission: str) -> bool:
        return self.is_owner or permission in self.permissions

    def in_scope(self, server_id: int) -> bool:
        return self.is_owner or self.all_servers or server_id in self.server_ids

    @property
    def scope(self) -> list[int] | None:
        """None means every server; otherwise the only server ids this person may see."""
        return None if self.is_owner or self.all_servers else sorted(self.server_ids)
