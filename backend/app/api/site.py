"""How the site looks and what things are called. The owner edits it, everyone sees it."""
from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from pydantic import Field, StringConstraints

from ..authentication.permissions import Actor
from ..authentication.sessions import owner_only
from ..errors import ApiError, not_found
from ..models.types import Strict
from ..services.audit import audit
from ..state import State, get_state

router = APIRouter(prefix="/api", tags=["site"])
COLORS = {"ink", "pit", "panel", "raised", "line", "line-strong", "crimson", "blood", "hot", "mute", "bone"}
IMAGES = {"logo", "banner"}
Key = Annotated[str, StringConstraints(pattern=r"^[a-z][A-Za-z0-9.]{1,59}$")]
Text = Annotated[str, StringConstraints(max_length=600)]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-f]{6}$")]


class SiteChange(Strict):
    """Only what is sent changes. null puts that one item back to the original."""
    texts: dict[Key, Text | None] = Field(default_factory=dict, max_length=500)
    colors: dict[str, Color | None] = Field(default_factory=dict, max_length=20)
    images: dict[str, UUID | None] = Field(default_factory=dict, max_length=5)


def _view(row) -> dict:
    return {"texts": row["texts"], "colors": row["colors"],
            "images": {k: f"/api/public/brand/{v}" for k, v in row["images"].items()}, "version": row["updated_at"].isoformat()}


@router.get("/public/site")
async def site(state: State = Depends(get_state)):
    return _view(await state.pool.fetchrow("SELECT * FROM site_settings"))


@router.get("/public/brand/{media_id}")
async def brand(media_id: UUID, state: State = Depends(get_state)):
    row = await state.pool.fetchrow("SELECT mime, data FROM media WHERE id = $1 AND purpose = 'brand' AND expires_at IS NULL", media_id)
    if row is None:
        raise not_found("That image")
    return Response(row["data"], media_type=row["mime"], headers={"Cache-Control": "public, max-age=31536000, immutable"})


def _merged(old: dict, change: dict) -> dict:
    return {k: v for k, v in {**old, **change}.items() if v is not None and v != ""}


@router.put("/owner/site")
async def change(body: SiteChange, actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    if set(body.colors) - COLORS or set(body.images) - IMAGES:
        raise ApiError(422, "INVALID", "That part of the design can't be changed.")
    new_images = {k: str(v) if v else None for k, v in body.images.items()}
    async with state.pool.acquire() as conn, conn.transaction():
        old = await conn.fetchrow("SELECT * FROM site_settings FOR UPDATE")
        for media_id in filter(None, new_images.values()):
            if not await conn.fetchval("UPDATE media SET expires_at = NULL WHERE id = $1 AND purpose = 'brand' RETURNING 1", UUID(media_id)):
                raise ApiError(422, "MEDIA_EXPIRED", "That image is no longer available. Please upload it again.")
        images = _merged(old["images"], new_images)
        row = await conn.fetchrow("UPDATE site_settings SET texts = $1, colors = $2, images = $3, updated_at = now() RETURNING *",
                                  _merged(old["texts"], body.texts), _merged(old["colors"], body.colors), images)
        gone = [UUID(v) for v in old["images"].values() if v not in images.values()]
        await conn.execute("DELETE FROM media WHERE id = ANY($1::uuid[])", gone)
    changed = [*body.texts, *(f"colour {c}" for c in body.colors), *body.images]
    await audit(state, "site.customize", "system", actor=actor, before={"texts": {k: old["texts"].get(k) for k in body.texts}},
                after=body.model_dump(mode="json", exclude_defaults=True), result=f"Changed the look: {', '.join(changed)[:160]}")
    state.hub.to_admins("site")
    state.hub.to_public("site")
    return _view(row)


@router.delete("/owner/site")
async def reset(actor: Actor = Depends(owner_only), state: State = Depends(get_state)):
    """Back to the original design."""
    old = await state.pool.fetchrow("SELECT * FROM site_settings")
    row = await state.pool.fetchrow("UPDATE site_settings SET texts = '{}', colors = '{}', images = '{}', updated_at = now() RETURNING *")
    await state.pool.execute("DELETE FROM media WHERE purpose = 'brand'")
    await audit(state, "site.reset", "system", actor=actor, before={"texts": old["texts"], "colors": old["colors"]},
                result="Put the original look back")
    state.hub.to_admins("site")
    state.hub.to_public("site")
    return _view(row)
