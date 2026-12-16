"""PostgreSQL pool and migrations."""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

import asyncpg

log = logging.getLogger("redguard.db")
MIGRATIONS = Path(__file__).parent / "migrations"
_LOCK_ID = 0x52454447  # "REDG": only one instance migrates at a time


async def _setup(conn: asyncpg.Connection) -> None:
    await conn.set_type_codec("jsonb", schema="pg_catalog", encoder=lambda v: json.dumps(v, default=str),
                              decoder=json.loads)


async def create_pool(dsn: str, *, attempts: int = 6) -> asyncpg.Pool:
    # Managed databases can still be starting when the web service boots.
    for attempt in range(1, attempts + 1):
        try:
            return await asyncpg.create_pool(dsn, min_size=1, max_size=8, init=_setup,
                                             command_timeout=20, max_inactive_connection_lifetime=240)
        except (OSError, asyncpg.PostgresConnectionError, asyncpg.CannotConnectNowError):
            if attempt == attempts:
                raise
            log.warning("database not reachable yet (attempt %s/%s)", attempt, attempts)
            await asyncio.sleep(min(2 ** attempt, 15))
    raise AssertionError("unreachable")


async def migrate(pool: asyncpg.Pool) -> list[str]:
    applied: list[str] = []
    async with pool.acquire() as conn:
        await conn.execute("SELECT pg_advisory_lock($1)", _LOCK_ID)
        try:
            await conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations "
                               "(name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())")
            done = {r["name"] for r in await conn.fetch("SELECT name FROM schema_migrations")}
            for path in sorted(MIGRATIONS.glob("*.sql")):
                if path.name in done:
                    continue
                async with conn.transaction():
                    await conn.execute(path.read_text(encoding="utf-8"))
                    await conn.execute("INSERT INTO schema_migrations (name) VALUES ($1)", path.name)
                applied.append(path.name)
                log.info("applied migration %s", path.name)
        finally:
            await conn.execute("SELECT pg_advisory_unlock($1)", _LOCK_ID)
    return applied
