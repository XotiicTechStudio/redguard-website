from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, SecretStr, field_validator

from ..authentication.permissions import PERMISSIONS
from .types import OneLine, Snowflake, Strict


class LoginStart(Strict):
    discord_id: Snowflake


class Password(Strict):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    password: SecretStr = Field(max_length=200)


class PasswordChange(Password):
    current: SecretStr = Field(max_length=200)


class ReviewReply(Strict):
    reply: str | None = Field(default=None, max_length=1000)


class OwnerMessageSettings(Strict):
    enabled: bool
    message: str | None = Field(default=None, max_length=1500)


class OwnerMessageSend(Strict):
    message: str | None = Field(default=None, max_length=1500)


class OperationRequest(Strict):
    action: str = Field(max_length=40)
    params: dict[str, Any] = Field(default_factory=dict)
    confirm: str | None = Field(default=None, max_length=120)
    idempotency_key: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")


class ScheduleRequest(Strict):
    run_at: datetime
    params: dict[str, Any]
    confirm: str | None = Field(default=None, max_length=120)

    @field_validator("run_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("needs a timezone")
        return value


class ProtectedChannels(Strict):
    channel_ids: list[Snowflake] = Field(max_length=500)


class AdminUpsert(Strict):
    permissions: list[str] = Field(max_length=50)
    all_servers: bool = False
    server_ids: list[Snowflake] = Field(default_factory=list, max_length=1000)
    active: bool = True

    @field_validator("permissions")
    @classmethod
    def _known(cls, value: list[str]) -> list[str]:
        unknown = set(value) - set(PERMISSIONS)
        if unknown:
            raise ValueError(f"unknown permission: {sorted(unknown)[0]}")
        return sorted(set(value))


class AdminCreate(AdminUpsert):
    discord_id: Snowflake


class ReviewSubmit(Strict):
    display_name: Annotated[OneLine, Field(min_length=2, max_length=40)]
    rating: Literal[5]                       # house rule: the other stars are out of order, and the page says so
    body: str = Field(min_length=10, max_length=1000)
    form_token: str = Field(max_length=200)
    website: str = Field(default="", max_length=200)   # honeypot: people never see this field


class ReviewModerate(Strict):
    status: Literal["approved", "rejected", "pending"]


class WallPublish(Strict):
    content_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    owner_agreed: Literal[True]              # the tick box: the server's owner agreed to this


class WallPropose(Strict):
    operation_id: UUID
    reason: Annotated[OneLine, Field(min_length=5, max_length=140)]
    invite_url: str | None = Field(default=None, pattern=r"^https://discord\.gg/[A-Za-z0-9-]{2,32}$")
    image_id: UUID | None = None
