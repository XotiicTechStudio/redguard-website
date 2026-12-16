from __future__ import annotations

from typing import Annotated

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, PlainSerializer


def _snowflake(value: object) -> int:
    text = str(value) if not isinstance(value, bool) else ""
    if not text.isascii() or not text.isdigit() or not 15 <= len(text) <= 20 or int(text) >= 2 ** 63:
        raise ValueError("must be a Discord ID (15 to 20 digits)")
    return int(text)


def _bits(value: object) -> int:
    text = str(value) if not isinstance(value, bool) else ""
    if not text.isascii() or not text.isdigit() or len(text) > 19:
        raise ValueError("must be a permission number")
    return int(text)


def _url(value: str) -> str:
    if len(value) > 2000 or not value.startswith(("https://", "http://")) or any(c.isspace() for c in value):
        raise ValueError("must be a full http(s) link")
    return value


def _one_line(value: str) -> str:
    value = " ".join(value.split())
    if not value:
        raise ValueError("can't be empty")
    return value


Snowflake = Annotated[int, BeforeValidator(_snowflake), PlainSerializer(str, return_type=str, when_used="json")]
PermissionBits = Annotated[int, BeforeValidator(_bits), PlainSerializer(str, return_type=str, when_used="json")]
HttpUrl = Annotated[str, AfterValidator(_url)]
OneLine = Annotated[str, AfterValidator(_one_line)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
