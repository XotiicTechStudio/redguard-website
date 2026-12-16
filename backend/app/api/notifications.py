from __future__ import annotations

from fastapi import APIRouter, Depends

from ..authentication.permissions import Actor
from ..authentication.sessions import current_actor
from ..services.activity_query import visible
from ..state import State, get_state
from ..statistics.queries import bot_status

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("")
async def notifications(actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    items: list[dict] = []
    seen = await state.pool.fetchval("SELECT notifications_seen_at FROM admins WHERE discord_id = $1", actor.id)
    bot = await bot_status(state)
    if not bot["online"]:
        items.append({"id": "bot-offline", "kind": "bot", "title": "The Discord bot is offline",
                      "detail": "Server management is paused until it reconnects.", "at": bot["last_seen_at"],
                      "unread": True, "link": "/admin"})
    if actor.can("reviews.moderate"):
        waiting = await state.pool.fetchrow("SELECT count(*) AS n, max(created_at) AS at FROM reviews WHERE status = 'pending'")
        if waiting["n"]:
            items.append({"id": "reviews", "kind": "review", "title": f"{waiting['n']} review(s) waiting for approval",
                          "detail": "", "at": waiting["at"].isoformat(), "unread": waiting["at"] > seen, "link": "/admin/reviews"})
    if actor.can("logs.view"):
        args: list = []
        clause = " AND ".join(["status IN ('failed','rejected')", *visible(actor, args)])
        for r in await state.pool.fetch(
                f"SELECT operation_id, action_type, server_name_snapshot, error_message, requested_at FROM activity_logs "
                f"WHERE {clause} AND requested_at > now() - interval '7 days' ORDER BY requested_at DESC LIMIT 15", *args):
            items.append({"id": str(r["operation_id"]), "kind": "error",
                          "title": f"{r['action_type']} failed" + (f" in {r['server_name_snapshot']}" if r["server_name_snapshot"] else ""),
                          "detail": r["error_message"] or "", "at": r["requested_at"].isoformat(),
                          "unread": r["requested_at"] > seen, "link": f"/admin/activity?operation={r['operation_id']}"})
    return {"items": items, "unread": sum(1 for i in items if i["unread"])}


@router.post("/seen")
async def mark_seen(actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    await state.pool.execute("UPDATE admins SET notifications_seen_at = now() WHERE discord_id = $1", actor.id)
    return {"ok": True}
