"""Writing to and reading from the permanent audit log."""
from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..authentication.permissions import Actor
    from ..state import State

TERMINAL = ("completed", "failed", "cancelled", "rejected")
# Events about other people's accounts stay with the owner.
OWNER_ONLY_CATEGORIES = ("security", "administrator")

_LIST_COLUMNS = """id, operation_id, server_id, server_name_snapshot, administrator_id, administrator_name,
    action_type, action_category, target_resource_id, target_resource_name, status, result, error_code,
    error_message, quantity, requested_at, started_at, completed_at, duration_ms"""
DETAIL_COLUMNS = _LIST_COLUMNS + ", before_state, after_state, request_params, confirmation"
LIST_COLUMNS = _LIST_COLUMNS
_IDS = ("server_id", "administrator_id", "id")


def public_row(row: Any) -> dict[str, Any]:
    """Snowflakes don't fit in JavaScript numbers, so IDs leave as strings."""
    data = dict(row)
    for key in _IDS:
        if data.get(key) is not None:
            data[key] = str(data[key])
    data["operation_id"] = str(data["operation_id"])
    for key in ("requested_at", "started_at", "completed_at"):
        data[key] = data[key].isoformat() if data.get(key) else None
    return data


async def audit(state: "State", action: str, category: str, *, actor: "Actor | None" = None,
                administrator_id: int | None = None, administrator_name: str | None = None,
                status: str = "completed", server_id: int | None = None, server_name: str | None = None,
                resource_id: str | None = None, resource_name: str | None = None, before: Any = None,
                after: Any = None, result: str | None = None, error_code: str | None = None,
                error_message: str | None = None, confirmation: Any = None) -> dict[str, Any]:
    """Record something the website itself did. It is finished the moment it is written."""
    if actor:
        administrator_id, administrator_name = actor.id, actor.username
    if server_id and not server_name:
        server_name = await state.pool.fetchval("SELECT name FROM servers WHERE server_id = $1", server_id)
    row = await state.pool.fetchrow(
        f"""INSERT INTO activity_logs (action_type, action_category, administrator_id, administrator_name, status,
                server_id, server_name_snapshot, target_resource_id, target_resource_name, before_state, after_state,
                result, error_code, error_message, confirmation, started_at, completed_at, duration_ms)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now(), now(), 0) RETURNING {LIST_COLUMNS}""",
        action, category, administrator_id, administrator_name, status, server_id, server_name, resource_id,
        resource_name, before, after, result, error_code, error_message, confirmation)
    entry = public_row(row)
    await state.hub.activity(entry)
    return entry
