from __future__ import annotations

import csv
import io
import json
from collections.abc import AsyncIterator
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from ..authentication.permissions import Actor
from ..authentication.sessions import current_actor, require
from ..errors import ApiError, forbidden, not_found
from ..services.activity_query import ActivityParams, order_by, visible, where
from ..services.audit import DETAIL_COLUMNS, LIST_COLUMNS, audit, public_row
from ..services.botlink import BotOffline, BotTimeout
from ..state import State, get_state
from ..statistics import queries

router = APIRouter(prefix="/api", tags=["activity"])
EXPORT_LIMIT = 50_000
_EXPORT_FIELDS = ["requested_at", "operation_id", "status", "action_type", "action_category", "server_id",
                  "server_name_snapshot", "administrator_id", "administrator_name", "target_resource_id",
                  "target_resource_name", "result", "error_code", "error_message", "started_at", "completed_at",
                  "duration_ms", "before_state", "after_state"]


@router.get("/activity")
async def list_activity(f: ActivityParams, actor: Actor = Depends(require("logs.view")), state: State = Depends(get_state)):
    clause, args = where(actor, f)
    total = await state.pool.fetchval(f"SELECT count(*) FROM activity_logs {clause}", *args)
    rows = await state.pool.fetch(f"SELECT {LIST_COLUMNS} FROM activity_logs {clause} {order_by(f)} "
                                  f"LIMIT {f.size} OFFSET {(f.page - 1) * f.size}", *args)
    return {"items": [public_row(r) for r in rows], "total": total, "page": f.page, "size": f.size}


@router.get("/activity/options")
async def options(actor: Actor = Depends(require("logs.view")), state: State = Depends(get_state)):
    """Real values for the filter menus."""
    args: list = []
    clause = " AND ".join(["TRUE", *visible(actor, args)])
    servers = await state.pool.fetch(
        f"SELECT server_id, (array_agg(server_name_snapshot ORDER BY requested_at DESC))[1] AS name FROM activity_logs "
        f"WHERE {clause} AND server_id IS NOT NULL GROUP BY server_id ORDER BY 2 LIMIT 500", *args)
    admins = await state.pool.fetch(
        f"SELECT administrator_id, (array_agg(administrator_name ORDER BY requested_at DESC))[1] AS name FROM activity_logs "
        f"WHERE {clause} AND administrator_id IS NOT NULL GROUP BY administrator_id ORDER BY 2 LIMIT 500", *args)
    actions = await state.pool.fetch(f"SELECT DISTINCT action_type FROM activity_logs WHERE {clause} ORDER BY 1", *args)
    return {"servers": [{"id": str(r["server_id"]), "name": r["name"]} for r in servers],
            "administrators": [{"id": str(r["administrator_id"]), "name": r["name"]} for r in admins],
            "actions": [r["action_type"] for r in actions]}


@router.get("/activity/statistics")
async def statistics(actor: Actor = Depends(require("logs.view")), state: State = Depends(get_state)):
    return await queries.activity_statistics(state, actor)


def _cell(value: object) -> str:
    if value is None:
        return ""
    text = json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list)) else str(value)
    # Spreadsheets run cells that start like this as formulas.
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@router.get("/activity/export")
async def export(f: ActivityParams, format: Literal["csv", "json"] = "csv",
                 actor: Actor = Depends(require("logs.export")), state: State = Depends(get_state)):
    if not actor.can("logs.view"):
        raise forbidden("Exporting also needs permission to view activity.")
    state.limiter.hit(f"export:{actor.id}", 10, 600)
    clause, args = where(actor, f)
    sql = f"SELECT {DETAIL_COLUMNS} FROM activity_logs {clause} {order_by(f)} LIMIT {EXPORT_LIMIT}"
    await audit(state, "logs.export", "administrator", actor=actor, result=f"Exported activity as {format.upper()}")

    async def stream() -> AsyncIterator[str]:
        async with state.pool.acquire() as conn, conn.transaction(readonly=True):
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            first = True
            if format == "csv":
                writer.writerow(_EXPORT_FIELDS)
            else:
                yield "["
            async for record in conn.cursor(sql, *args, prefetch=500):
                public = public_row(record)
                row = {k: public[k] for k in _EXPORT_FIELDS}
                if format == "csv":
                    writer.writerow([_cell(v) for v in row.values()])
                    if buffer.tell() > 32_768:
                        yield buffer.getvalue()
                        buffer.seek(0)
                        buffer.truncate()
                else:
                    yield ("" if first else ",\n") + json.dumps(row, ensure_ascii=False)
                    first = False
            yield buffer.getvalue() if format == "csv" else "]"

    media = "text/csv; charset=utf-8" if format == "csv" else "application/json"
    return StreamingResponse(stream(), media_type=media,
                             headers={"Content-Disposition": f'attachment; filename="redguard-activity.{format}"'})


async def _readable(state: State, actor: Actor, operation_id: UUID):
    """The row, if this person may see it. People can always follow operations they started themselves."""
    args: list = [operation_id, actor.id]
    clause = " AND ".join(["TRUE", *visible(actor, args)]) if actor.can("logs.view") else "FALSE"
    row = await state.pool.fetchrow(f"SELECT {DETAIL_COLUMNS} FROM activity_logs "
                                    f"WHERE operation_id = $1 AND (administrator_id = $2 OR ({clause}))", *args)
    if row is None:
        raise not_found("That operation")
    return row


@router.get("/operations/{operation_id}")
async def operation(operation_id: UUID, actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    row = await _readable(state, actor, operation_id)
    events = await state.pool.fetch("SELECT event_id, status, occurred_at, received_at, payload->>'result' AS result "
                                    "FROM activity_events WHERE operation_id = $1 ORDER BY occurred_at, received_at",
                                    operation_id)
    return {**public_row(row), "events": [
        {"event_id": str(e["event_id"]), "status": e["status"], "result": e["result"],
         "occurred_at": e["occurred_at"].isoformat(), "received_at": e["received_at"].isoformat()} for e in events]}


@router.post("/operations/{operation_id}/cancel")
async def cancel(operation_id: UUID, actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    row = await _readable(state, actor, operation_id)
    if row["administrator_id"] != actor.id and not actor.is_owner:
        raise forbidden("Only the person who started this, or the owner, can cancel it.")
    if row["status"] not in ("pending", "running"):
        raise ApiError(409, "ALREADY_FINISHED", "That operation has already finished.")
    try:
        reply = await state.bot.request("op.cancel", {"operation_id": str(operation_id)})
    except (BotOffline, BotTimeout):
        raise ApiError(503, "BOT_OFFLINE", "The bot can't be reached, so the operation can't be cancelled.") from None
    if not reply["data"]["cancelling"]:
        raise ApiError(409, "NOT_CANCELLABLE", "That operation is already past the point where it can be cancelled.")
    return {"ok": True}
