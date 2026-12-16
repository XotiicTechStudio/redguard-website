"""Durable storage for the bot's moderation cases (warnings, temporary bans, history)."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends

from ..state import State, get_state
from .internal import signed

router = APIRouter(prefix="/internal/bot/moderation", include_in_schema=False)


def _case(r) -> dict[str, Any]:
    return {"case_no": r["case_no"], "server_id": str(r["server_id"]), "user_id": str(r["user_id"]), "user_name": r["user_name"],
            "moderator_name": r["moderator_name"], "action": r["action"], "reason": r["reason"], "active": r["closed_at"] is None,
            "created_at": r["created_at"].isoformat(), "expires_at": r["expires_at"].isoformat() if r["expires_at"] else None}


@router.post("/case")
async def open_case(body: dict = Depends(signed), state: State = Depends(get_state)):
    server_id, user_id = int(body["server_id"]), int(body["user_id"])
    async with state.pool.acquire() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock($1)", server_id)          # one case number at a time per server
        row = await conn.fetchrow(
            """INSERT INTO moderation_cases (server_id, case_no, user_id, user_name, moderator_id, moderator_name, action, reason, expires_at)
               VALUES ($1, (SELECT coalesce(max(case_no), 0) + 1 FROM moderation_cases WHERE server_id = $1), $2,$3,$4,$5,$6,$7,$8)
               RETURNING *""", server_id, user_id, body["user_name"], int(body["moderator_id"]), body["moderator_name"], body["action"],
            body.get("reason"), datetime.fromisoformat(body["expires_at"]) if body.get("expires_at") else None)
        warnings = await conn.fetchval("SELECT count(*) FROM moderation_cases WHERE server_id = $1 AND user_id = $2 AND action = 'warn' "
                                       "AND closed_at IS NULL", server_id, user_id)
        log_channel = await conn.fetchval("SELECT mod_log_channel_id FROM servers WHERE server_id = $1", server_id)
    return {"case": _case(row), "warnings": warnings, "log_channel_id": str(log_channel) if log_channel else None}


@router.post("/history")
async def history(body: dict = Depends(signed), state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT * FROM moderation_cases WHERE server_id = $1 AND user_id = $2 ORDER BY case_no DESC LIMIT 20",
                                  int(body["server_id"]), int(body["user_id"]))
    return {"cases": [_case(r) for r in rows]}


@router.post("/close")
async def close(body: dict = Depends(signed), state: State = Depends(get_state)):
    """Close warnings, or a temporary ban that ended. The case itself stays in the history."""
    rows = await state.pool.fetch(
        "UPDATE moderation_cases SET closed_at = now() WHERE server_id = $1 AND user_id = $2 AND action = $3 AND closed_at IS NULL "
        "AND ($4::int IS NULL OR case_no = $4) RETURNING case_no",
        int(body["server_id"]), int(body["user_id"]), body["action"], body.get("case_no"))
    return {"closed": [r["case_no"] for r in rows]}


@router.post("/due", dependencies=[Depends(signed)])
async def due(state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT * FROM moderation_cases WHERE action = 'tempban' AND closed_at IS NULL AND expires_at <= now() "
                                  "ORDER BY expires_at LIMIT 50")
    return {"cases": [_case(r) for r in rows]}


@router.post("/log-channel")
async def log_channel(body: dict = Depends(signed), state: State = Depends(get_state)):
    await state.pool.execute("UPDATE servers SET mod_log_channel_id = $2 WHERE server_id = $1", int(body["server_id"]),
                             int(body["channel_id"]) if body.get("channel_id") else None)
    return {"ok": True}
