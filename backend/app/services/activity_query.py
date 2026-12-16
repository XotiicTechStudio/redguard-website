"""Search, filter, sort and page through the audit log within what the reader may see."""
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import Query
from pydantic import BaseModel, ConfigDict, Field

from ..authentication.permissions import Actor
from ..models.types import Snowflake
from .audit import OWNER_ONLY_CATEGORIES

Status = Literal["pending", "running", "completed", "failed", "cancelled", "rejected"]
Category = Literal["bot", "server", "channel", "role", "message", "invitation", "administrator", "security",
                   "backup", "system", "moderation", "errors"]
SORTS = {"time": "requested_at", "duration": "duration_ms", "action": "action_type", "server": "server_name_snapshot",
         "administrator": "administrator_name", "status": "status"}


class ActivityFilter(BaseModel):
    model_config = ConfigDict(extra="ignore")
    q: str = Field(default="", max_length=100)
    server_id: Snowflake | None = None
    administrator_id: Snowflake | None = None
    action: str | None = Field(default=None, max_length=40)
    status: Status | None = None
    category: Category | None = None
    resource_id: str | None = Field(default=None, max_length=40)
    since: datetime | None = None
    until: datetime | None = None
    sort: Literal["time", "duration", "action", "server", "administrator", "status"] = "time"
    order: Literal["asc", "desc"] = "desc"
    page: int = Field(default=1, ge=1, le=2000)
    size: int = Field(default=50, ge=1, le=100)


ActivityParams = Annotated[ActivityFilter, Query()]


def visible(actor: Actor, args: list[Any]) -> list[str]:
    if actor.is_owner:
        return []
    args.append(list(OWNER_ONLY_CATEGORIES))
    clauses = [f"NOT (action_category = ANY(${len(args)}::text[]))"]
    if actor.scope is not None:
        args.append(actor.scope)
        clauses.append(f"(server_id IS NULL OR server_id = ANY(${len(args)}::bigint[]))")
    return clauses


def where(actor: Actor, f: ActivityFilter) -> tuple[str, list[Any]]:
    args: list[Any] = []
    clauses = visible(actor, args)

    def add(sql: str, value: Any) -> None:
        args.append(value)
        clauses.append(sql.format(f"${len(args)}"))

    if f.q.strip():
        escaped = f.q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        add("concat_ws(' ', action_type, target_resource_name, target_resource_id, result, error_code, error_message, "
            "administrator_name, administrator_id, server_name_snapshot, server_id, operation_id) ILIKE {}", f"%{escaped}%")
    if f.server_id:
        add("server_id = {}", f.server_id)
    if f.administrator_id:
        add("administrator_id = {}", f.administrator_id)
    if f.action:
        add("action_type = {}", f.action)
    if f.status:
        add("status = {}", f.status)
    if f.category == "errors":
        clauses.append("status IN ('failed','rejected')")
    elif f.category:
        add("action_category = {}", f.category)
    if f.resource_id:
        add("target_resource_id = {}", f.resource_id)
    if f.since:
        add("requested_at >= {}", f.since)
    if f.until:
        add("requested_at <= {}", f.until)
    return ("WHERE " + " AND ".join(clauses)) if clauses else "", args


def order_by(f: ActivityFilter) -> str:
    direction = f.order.upper()
    if f.sort == "time":
        return f"ORDER BY requested_at {direction}, id {direction}"
    return f"ORDER BY {SORTS[f.sort]} {direction} NULLS LAST, id DESC"
