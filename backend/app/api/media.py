"""Image uploads. Files are stored in PostgreSQL and expire unless something keeps them."""
from __future__ import annotations

from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Form, Response, UploadFile

from ..authentication.permissions import Actor
from ..authentication.sessions import current_actor, deny
from ..errors import forbidden, not_found
from ..security.uploads import MAX_UPLOAD, clean_image
from ..state import State, get_state

router = APIRouter(prefix="/api", tags=["media"])
_PERMISSION = {"message": "messages.send", "icon": "server.settings", "wall": "wall.manage"}


@router.post("/uploads", status_code=201)
async def upload(file: UploadFile, purpose: Literal["message", "icon", "wall", "brand"] = Form(),
                 actor: Actor = Depends(current_actor), state: State = Depends(get_state)):
    if purpose == "brand":
        if not actor.is_owner:
            raise forbidden()
    elif not actor.can(_PERMISSION[purpose]):
        raise await deny(state, actor, f"Missing permission: {_PERMISSION[purpose]}")
    state.limiter.hit(f"upload:{actor.id}", 30, 600)
    image = await clean_image(await file.read(MAX_UPLOAD + 1), file.filename or "image", purpose)
    media_id = await state.pool.fetchval(
        "INSERT INTO media (purpose, filename, mime, data, width, height, uploaded_by, expires_at) "
        "VALUES ($1,$2,$3,$4,$5,$6,$7, now() + $8::interval) RETURNING id",
        purpose, image.filename, image.mime, image.data, image.width, image.height, actor.id, timedelta(days=1))
    return {"id": str(media_id), "url": f"/api/uploads/{media_id}", "filename": image.filename,
            "width": image.width, "height": image.height, "bytes": len(image.data)}


@router.get("/uploads/{media_id}")
async def view(media_id: UUID, _: Actor = Depends(current_actor), state: State = Depends(get_state)):
    row = await state.pool.fetchrow("SELECT mime, data FROM media WHERE id = $1", media_id)
    if row is None:
        raise not_found("That image")
    return Response(row["data"], media_type=row["mime"], headers={"Cache-Control": "private, max-age=86400, immutable"})
