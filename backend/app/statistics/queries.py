"""Numbers for the dashboard. Every figure is counted from real records."""
from __future__ import annotations

from typing import Any

from ..authentication.permissions import Actor
from ..services.activity_query import visible
from ..services.audit import LIST_COLUMNS, public_row
from ..services.operations import MANAGEMENT
from ..state import State

# Operations = things administrators asked the bot to do.
_OPS = "administrator_id IS NOT NULL AND action_category IN (" + ",".join(f"'{c}'" for c in MANAGEMENT) + ")"


async def bot_status(state: State) -> dict[str, Any]:
    row = await state.pool.fetchrow(
        "SELECT *, coalesce(last_seen_at > now() - interval '75 seconds', false) AS fresh FROM bot_status")
    link = row["fresh"] if state.bot.uses_https else state.bot.socket_connected
    online = bool(link and row["fresh"] and row["gateway_ready"])
    return {"online": online, "link": bool(link), "gateway_ready": bool(row["gateway_ready"] and row["fresh"]),
            "transport": "https" if state.bot.uses_https else "websocket",
            "latency_ms": row["latency_ms"] if online else None,
            "started_at": row["started_at"].isoformat() if online and row["started_at"] else None,
            "last_seen_at": row["last_seen_at"].isoformat() if row["last_seen_at"] else None,
            "name": row["bot_name"], "avatar_url": row["bot_avatar"],
            "id": str(row["bot_id"]) if row["bot_id"] else None, "version": row["version"],
            "outbox_depth": row["outbox_depth"]}


async def overview(state: State, actor: Actor) -> dict[str, Any]:
    scope = actor.scope
    servers = await state.pool.fetchrow(
        """SELECT count(*) AS servers, coalesce(sum(member_count), 0) AS members, coalesce(sum(channel_count), 0) AS channels,
                  coalesce(sum(role_count), 0) AS roles
           FROM servers WHERE connected AND ($1::bigint[] IS NULL OR server_id = ANY($1))""", scope)
    activity = await state.pool.fetchrow(
        f"""SELECT count(DISTINCT server_id) FILTER (WHERE status = 'completed') AS managed,
                   count(*) FILTER (WHERE status = 'completed') AS successful,
                   coalesce(sum(quantity) FILTER (WHERE action_type = 'message.send'), 0) AS messages
            FROM activity_logs WHERE {_OPS} AND ($1::bigint[] IS NULL OR server_id = ANY($1))""", scope)
    return {"connected_servers": servers["servers"], "managed_servers": activity["managed"],
            "members": servers["members"], "channels": servers["channels"], "roles": servers["roles"],
            "messages_sent": activity["messages"], "successful_operations": activity["successful"],
            "bot": await bot_status(state)}


async def activity_statistics(state: State, actor: Actor) -> dict[str, Any]:
    args: list[Any] = []
    clause = " AND ".join([_OPS, *visible(actor, args)])
    totals = await state.pool.fetchrow(
        f"""SELECT count(*) AS total, count(*) FILTER (WHERE status = 'completed') AS successful,
                   count(*) FILTER (WHERE status IN ('failed','rejected')) AS failed,
                   count(*) FILTER (WHERE requested_at >= date_trunc('day', now())) AS today,
                   count(*) FILTER (WHERE requested_at >= date_trunc('week', now())) AS week,
                   count(*) FILTER (WHERE requested_at >= date_trunc('month', now())) AS month
            FROM activity_logs WHERE {clause}""", *args)
    daily = await state.pool.fetch(
        f"""SELECT d::date AS day, coalesce(a.ok, 0) AS ok, coalesce(a.bad, 0) AS bad
            FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d
            LEFT JOIN (SELECT date_trunc('day', requested_at) AS day, count(*) FILTER (WHERE status = 'completed') AS ok,
                              count(*) FILTER (WHERE status IN ('failed','rejected')) AS bad
                       FROM activity_logs WHERE {clause} AND requested_at >= date_trunc('day', now()) - interval '29 days'
                       GROUP BY 1) a ON a.day = d ORDER BY 1""", *args)
    servers = await state.pool.fetch(
        f"""SELECT server_id, (array_agg(server_name_snapshot ORDER BY requested_at DESC))[1] AS name, count(*) AS count
            FROM activity_logs WHERE {clause} AND server_id IS NOT NULL GROUP BY 1 ORDER BY 3 DESC, 2 LIMIT 6""", *args)
    actions = await state.pool.fetch(
        f"SELECT action_type AS name, count(*) AS count FROM activity_logs WHERE {clause} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6", *args)
    errors = await state.pool.fetch(
        f"SELECT {LIST_COLUMNS} FROM activity_logs WHERE {clause} AND status IN ('failed','rejected') "
        f"ORDER BY requested_at DESC LIMIT 5", *args)
    return {**dict(totals), "timezone": "UTC",
            "daily": [{"day": r["day"].isoformat(), "ok": r["ok"], "bad": r["bad"]} for r in daily],
            "servers": [{"id": str(r["server_id"]), "name": r["name"], "count": r["count"]} for r in servers],
            "actions": [dict(r) for r in actions], "errors": [public_row(r) for r in errors]}
