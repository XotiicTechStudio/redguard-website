"""Every operation the bot can perform: its parameters, required permission and confirmation rule."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from .types import HttpUrl, OneLine, PermissionBits, Snowflake, Strict

ChannelType = Literal["text", "voice", "category", "announcement", "forum", "stage"]
ChannelName = Annotated[OneLine, Field(min_length=1, max_length=100)]
MAX_BULK_CHANNELS = 50
MAX_BULK_DELETE = 50
MAX_MESSAGES = 10
MIN_MESSAGE_DELAY = 2


def _unique(values: list[int]) -> list[int]:
    if len(set(values)) != len(values):
        raise ValueError("contains the same item twice")
    return values


class Overwrite(Strict):
    target_id: Snowflake
    target_type: Literal["role", "member"] = "role"
    allow: PermissionBits = 0
    deny: PermissionBits = 0

    @model_validator(mode="after")
    def _disjoint(self) -> "Overwrite":
        if self.allow & self.deny:
            raise ValueError("a permission can't be allowed and denied at the same time")
        return self


class ServerUpdate(Strict):
    name: Annotated[OneLine, Field(min_length=2, max_length=100)] | None = None
    icon_media_id: UUID | None = None
    remove_icon: bool = False
    description: str | None = Field(default=None, max_length=300)
    verification_level: int | None = Field(default=None, ge=0, le=4)
    default_notifications: int | None = Field(default=None, ge=0, le=1)
    explicit_content_filter: int | None = Field(default=None, ge=0, le=2)
    afk_channel_id: Snowflake | None = None
    afk_timeout: Literal[60, 300, 900, 1800, 3600] | None = None
    system_channel_id: Snowflake | None = None

    @model_validator(mode="after")
    def _something(self) -> "ServerUpdate":
        if not self.model_fields_set:
            raise ValueError("nothing to change")
        for key in ("name", "verification_level", "default_notifications", "explicit_content_filter", "afk_timeout"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError(f"{key} can't be empty")
        if self.icon_media_id and self.remove_icon:
            raise ValueError("choose a new icon or remove the icon, not both")
        return self


class ChannelCreate(Strict):
    name: ChannelName
    type: ChannelType = "text"
    parent_id: Snowflake | None = None
    topic: str | None = Field(default=None, max_length=1024)
    nsfw: bool = False
    slowmode: int = Field(default=0, ge=0, le=21600)
    overwrites: list[Overwrite] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _category(self) -> "ChannelCreate":
        if self.type == "category" and self.parent_id:
            raise ValueError("a category can't be inside another category")
        return self


class ChannelBulkCreate(Strict):
    name: Annotated[OneLine, Field(min_length=1, max_length=90)]
    quantity: int = Field(ge=1, le=MAX_BULK_CHANNELS)
    pattern: str = Field(default="{name}-{n}", min_length=3, max_length=60)
    start: int = Field(default=1, ge=0, le=9999)
    type: ChannelType = "text"
    parent_id: Snowflake | None = None
    overwrites: list[Overwrite] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _names(self) -> "ChannelBulkCreate":
        if self.type == "category" and self.parent_id:
            raise ValueError("a category can't be inside another category")
        if "{n}" not in self.pattern and "{nn}" not in self.pattern and self.quantity > 1:
            raise ValueError("the pattern needs {n} or {nn} so every name is different")
        if any(not 1 <= len(name) <= 100 for name in self.names()):
            raise ValueError("a generated name is longer than 100 characters")
        return self

    def names(self) -> list[str]:
        return [self.pattern.replace("{name}", self.name).replace("{nn}", f"{n:02d}").replace("{n}", str(n))
                for n in range(self.start, self.start + self.quantity)]


class ChannelEdit(Strict):
    channel_id: Snowflake
    name: ChannelName | None = None
    topic: str | None = Field(default=None, max_length=1024)
    nsfw: bool | None = None
    slowmode: int | None = Field(default=None, ge=0, le=21600)
    user_limit: int | None = Field(default=None, ge=0, le=99)
    parent_id: Snowflake | None = None

    @model_validator(mode="after")
    def _something(self) -> "ChannelEdit":
        if self.model_fields_set <= {"channel_id"}:
            raise ValueError("nothing to change")
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name can't be empty")
        return self


class ChannelPermissions(Strict):
    channel_id: Snowflake
    overwrites: list[Overwrite] = Field(default_factory=list, max_length=50)
    remove: list[Snowflake] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _something(self) -> "ChannelPermissions":
        targets = [o.target_id for o in self.overwrites] + self.remove
        if not targets:
            raise ValueError("nothing to change")
        _unique(targets)
        return self


class ChannelPosition(Strict):
    id: Snowflake
    position: int = Field(ge=0, le=1000)
    parent_id: Snowflake | None = None


class ChannelReorder(Strict):
    channels: list[ChannelPosition] = Field(min_length=1, max_length=500)

    @field_validator("channels")
    @classmethod
    def _once(cls, value: list[ChannelPosition]) -> list[ChannelPosition]:
        _unique([c.id for c in value])
        return value


class ChannelDelete(Strict):
    channel_ids: list[Snowflake] = Field(min_length=1, max_length=MAX_BULK_DELETE)
    _u = field_validator("channel_ids")(_unique)


class RoleCreate(Strict):
    name: Annotated[OneLine, Field(min_length=1, max_length=100)]
    color: int = Field(default=0, ge=0, le=0xFFFFFF)
    hoist: bool = False
    mentionable: bool = False
    permissions: PermissionBits = 0


class RoleEdit(Strict):
    role_id: Snowflake
    name: Annotated[OneLine, Field(min_length=1, max_length=100)] | None = None
    color: int | None = Field(default=None, ge=0, le=0xFFFFFF)
    hoist: bool | None = None
    mentionable: bool | None = None
    permissions: PermissionBits | None = None

    @model_validator(mode="after")
    def _something(self) -> "RoleEdit":
        changed = self.model_fields_set - {"role_id"}
        if not changed:
            raise ValueError("nothing to change")
        if any(getattr(self, key) is None for key in changed):
            raise ValueError("changed values can't be empty")
        return self


class RoleReorder(Strict):
    """Role IDs from highest to lowest. Only the listed roles move."""
    role_ids: list[Snowflake] = Field(min_length=2, max_length=250)
    _u = field_validator("role_ids")(_unique)


class RoleDelete(Strict):
    role_ids: list[Snowflake] = Field(min_length=1, max_length=25)
    _u = field_validator("role_ids")(_unique)


class ImageRef(Strict):
    url: HttpUrl | None = None
    media_id: UUID | None = None

    @model_validator(mode="after")
    def _one(self) -> "ImageRef":
        if (self.url is None) == (self.media_id is None):
            raise ValueError("give either a link or an uploaded image")
        return self


class EmbedField(Strict):
    name: str = Field(min_length=1, max_length=256)
    value: str = Field(min_length=1, max_length=1024)
    inline: bool = False


class Embed(Strict):
    title: str | None = Field(default=None, max_length=256)
    description: str | None = Field(default=None, max_length=4096)
    url: HttpUrl | None = None
    color: int | None = Field(default=None, ge=0, le=0xFFFFFF)
    author_name: str | None = Field(default=None, max_length=256)
    author_url: HttpUrl | None = None
    author_icon: ImageRef | None = None
    thumbnail: ImageRef | None = None
    image: ImageRef | None = None
    footer_text: str | None = Field(default=None, max_length=2048)
    footer_icon: ImageRef | None = None
    timestamp: bool = False
    fields: list[EmbedField] = Field(default_factory=list, max_length=25)

    @model_validator(mode="after")
    def _limits(self) -> "Embed":
        total = sum(len(t or "") for t in (self.title, self.description, self.author_name, self.footer_text))
        total += sum(len(f.name) + len(f.value) for f in self.fields)
        if total > 6000:
            raise ValueError("an embed can hold at most 6000 characters in total")
        if not (self.title or self.description or self.author_name or self.footer_text or self.image
                or self.thumbnail or self.fields):
            raise ValueError("the embed is empty")
        if (self.author_icon or self.author_url) and not self.author_name:
            raise ValueError("an author icon or link needs an author name")
        if self.footer_icon and not self.footer_text:
            raise ValueError("a footer icon needs footer text")
        return self


class LinkButton(Strict):
    """Link buttons need no handler, so every one of them works."""
    label: str = Field(min_length=1, max_length=80)
    url: Annotated[HttpUrl, Field(max_length=512)]


class MessageSend(Strict):
    channel_id: Snowflake
    content: str | None = Field(default=None, max_length=2000)
    embed: Embed | None = None
    buttons: list[LinkButton] = Field(default_factory=list, max_length=5)
    quantity: int = Field(default=1, ge=1, le=MAX_MESSAGES)
    delay_seconds: int = Field(default=5, ge=MIN_MESSAGE_DELAY, le=300)
    mention_everyone: bool = False

    @model_validator(mode="after")
    def _rules(self) -> "MessageSend":
        if not self.content and not self.embed:
            raise ValueError("write some text or fill in the embed")
        if self.mention_everyone and self.quantity > 1:
            raise ValueError("a message that pings everyone can only be sent once")
        return self

    def media_ids(self) -> list[UUID]:
        if not self.embed:
            return []
        refs = (self.embed.author_icon, self.embed.thumbnail, self.embed.image, self.embed.footer_icon)
        return [r.media_id for r in refs if r and r.media_id]


class InviteCreate(Strict):
    channel_id: Snowflake
    max_age: int = Field(default=86400, ge=0, le=604800)
    max_uses: int = Field(default=0, ge=0, le=100)
    temporary: bool = False


class InviteRevoke(Strict):
    code: str = Field(pattern=r"^[A-Za-z0-9-]{2,32}$")


class BackupCreate(Strict):
    label: str = Field(default="", max_length=80)


class ServerReset(Strict):
    roles: bool = True          # also delete the roles; who had them is saved
    starter: bool = True        # leave one channel called general


class BackupRestore(Strict):
    backup_id: UUID
    parts: list[Literal["roles", "channels", "permissions", "settings"]] = Field(min_length=1, max_length=4)
    _u = field_validator("parts")(_unique)


@dataclass(frozen=True, slots=True)
class Action:
    model: type[Strict]
    permission: str
    category: str
    label: str
    needs_confirmation: Callable[[Any], bool] = lambda _params: False
    target: Callable[[Any], int | str | None] = lambda _params: None


ACTIONS: dict[str, Action] = {
    "server.update": Action(ServerUpdate, "server.settings", "server", "Server settings updated"),
    "server.reset": Action(ServerReset, "channels.delete", "server", "Server cleared for a fresh start", lambda p: True),
    "channel.create": Action(ChannelCreate, "channels.manage", "channel", "Channel created"),
    "channel.bulk_create": Action(ChannelBulkCreate, "channels.manage", "channel", "Channels created"),
    "channel.edit": Action(ChannelEdit, "channels.manage", "channel", "Channel updated", target=lambda p: p.channel_id),
    "channel.permissions": Action(ChannelPermissions, "channels.manage", "channel", "Channel permissions updated",
                                  target=lambda p: p.channel_id),
    "channel.reorder": Action(ChannelReorder, "channels.manage", "channel", "Channels reordered"),
    "channel.delete": Action(ChannelDelete, "channels.delete", "channel", "Channels deleted", lambda p: True,
                             lambda p: p.channel_ids[0] if len(p.channel_ids) == 1 else None),
    "role.create": Action(RoleCreate, "roles.manage", "role", "Role created"),
    "role.edit": Action(RoleEdit, "roles.manage", "role", "Role updated", target=lambda p: p.role_id),
    "role.reorder": Action(RoleReorder, "roles.manage", "role", "Roles reordered"),
    "role.delete": Action(RoleDelete, "roles.delete", "role", "Roles deleted", lambda p: True,
                          lambda p: p.role_ids[0] if len(p.role_ids) == 1 else None),
    "message.send": Action(MessageSend, "messages.send", "message", "Message sent",
                           lambda p: p.quantity > 1 or p.mention_everyone, lambda p: p.channel_id),
    "invite.create": Action(InviteCreate, "invites.manage", "invitation", "Invitation created",
                            target=lambda p: p.channel_id),
    "invite.revoke": Action(InviteRevoke, "invites.manage", "invitation", "Invitation revoked",
                            target=lambda p: p.code),
    "backup.create": Action(BackupCreate, "backups.create", "backup", "Backup created"),
    "backup.restore": Action(BackupRestore, "backups.restore", "backup", "Backup restored", lambda p: True),
}
