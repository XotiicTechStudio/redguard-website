"""REDGUARD web service: public site, dashboard API and the bot's counterpart."""
from __future__ import annotations

import asyncio
import contextlib
import logging
import re
from pathlib import Path

import asyncpg
import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException

from .api import activity, console, internal, media, moderation, notifications, owner, owner_message, servers, site, wall
from .authentication import router as authentication
from .config import Settings
from .database.pool import create_pool, migrate
from .errors import ApiError
from .reviews import router as reviews
from .security.middleware import SecurityMiddleware
from .services import background, operations
from .services.audit import audit
from .services.botlink import BotLink
from .state import State
from .websocket import router as websocket
from .websocket.hub import Hub

log = logging.getLogger("redguard")


def _error(status: int, code: str, message: str, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status, headers)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()  # type: ignore[call-arg]

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI):
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
        logging.getLogger("httpx").setLevel(logging.WARNING)     # its INFO lines contain full URLs
        pool = await create_pool(settings.database_url.get_secret_value())
        applied = await migrate(pool)
        http = httpx.AsyncClient(timeout=10, follow_redirects=False)
        state = State(settings=settings, pool=pool, http=http, hub=Hub(), bot=None)  # type: ignore[arg-type]
        state.bot = BotLink(settings, http, state.nonces)
        app.state.redguard = state
        # The owner is always known, even before their first sign-in (the bot's ! commands need that).
        await pool.execute("INSERT INTO admins (discord_id) VALUES ($1) ON CONFLICT DO NOTHING", settings.owner_user_id)
        if settings.reset_owner_password:
            await pool.execute("UPDATE admins SET password_hash = NULL, password_set_at = NULL WHERE discord_id = $1", settings.owner_user_id)
            await pool.execute("DELETE FROM sessions WHERE discord_id = $1", settings.owner_user_id)
            log.warning("the owner's password was removed; now delete RESET_OWNER_PASSWORD again")
        for name in applied:
            await audit(state, "system.migration", "system", result=f"Database updated: {name}")
        loops = [asyncio.create_task(background.scheduler_loop(state)), asyncio.create_task(background.maintenance_loop(state))]
        log.info("ready at %s (bot commands over %s)", settings.origin, "HTTPS" if state.bot.uses_https else "WebSocket")
        try:
            yield
        finally:
            for task in loops:
                task.cancel()
            await asyncio.gather(*loops, return_exceptions=True)
            await operations.wait_for_tasks()
            await http.aclose()
            await pool.close()

    docs = settings.environment == "development"
    app = FastAPI(title="REDGUARD", lifespan=lifespan, docs_url="/api/docs" if docs else None, redoc_url=None,
                  openapi_url="/api/openapi.json" if docs else None)
    app.add_middleware(SecurityMiddleware)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError):
        return _error(exc.status, exc.code, exc.message, {"Retry-After": str(exc.retry_after)} if exc.retry_after else None)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError):
        first = exc.errors()[0]
        where = " → ".join(str(p) for p in first["loc"][1:])
        message = str(first["msg"]).removeprefix("Value error, ")
        return _error(422, "INVALID", f"{where}: {message}" if where else message)

    @app.exception_handler(asyncpg.DataError)
    async def bad_value(_: Request, __: asyncpg.DataError):      # e.g. an ID that is too large for BIGINT
        return _error(422, "INVALID", "One of the values is out of range.")

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException):
        return _error(exc.status_code, "HTTP_ERROR", str(exc.detail))

    @app.exception_handler(Exception)
    async def crash(request: Request, exc: Exception):
        log.error("unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return _error(500, "INTERNAL", "Something went wrong on our side. It has been logged.")

    @app.get("/healthz", include_in_schema=False)
    async def health(request: Request):
        await request.app.state.redguard.pool.fetchval("SELECT 1")
        return {"ok": True}

    for module in (authentication, servers, activity, media, notifications, owner, reviews, wall, internal, console, moderation,
                   owner_message, site, websocket):
        app.include_router(module.router)
    _serve_frontend(app, settings.static_dir)
    return app


def _serve_frontend(app: FastAPI, root: Path) -> None:
    root = root.resolve()

    @app.get("/{path:path}", include_in_schema=False)
    async def frontend(path: str):
        if path.startswith(("api/", "internal/", "ws/")):
            return _error(404, "NOT_FOUND", "There is nothing here.")
        target = (root / path).resolve()
        if path and target.is_relative_to(root) and target.is_file():
            # Build files have a content hash in their name; artwork and audio don't.
            cache = "public, max-age=31536000, immutable" if path.startswith("build/") else "public, max-age=604800"
            return FileResponse(target, headers={"Cache-Control": cache})
        if re.search(r"\.[a-z0-9]{2,5}$", path):
            return _error(404, "NOT_FOUND", "There is nothing here.")
        index = root / "index.html"
        if not index.is_file():
            return _error(503, "NO_FRONTEND", "The website hasn't been built yet. Run: npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
