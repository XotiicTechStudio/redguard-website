"""Image validation. Every upload is decoded and re-encoded, which also strips metadata."""
from __future__ import annotations

import asyncio
import io
import re
import warnings
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

from ..errors import ApiError

Image.MAX_IMAGE_PIXELS = 40_000_000
MAX_UPLOAD = 8 * 1024 * 1024
_FORMATS = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp", "GIF": "gif"}
_MIME = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "gif": "image/gif"}


@dataclass(slots=True)
class CleanImage:
    data: bytes
    mime: str
    filename: str
    width: int
    height: int


def _process(data: bytes, filename: str, purpose: str) -> CleanImage:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            Image.open(io.BytesIO(data), formats=list(_FORMATS)).verify()
            image = Image.open(io.BytesIO(data), formats=list(_FORMATS))
            kind = _FORMATS[image.format or ""]
            if kind == "gif":
                if purpose != "message":
                    raise ApiError(422, "BAD_IMAGE", "GIF is only supported in messages. Use PNG, JPG or WEBP here.")
                if getattr(image, "n_frames", 1) > 400:
                    raise ApiError(422, "BAD_IMAGE", "That GIF has too many frames.")
                width, height, out = image.width, image.height, data   # re-encoding would break animation
            else:
                image = ImageOps.exif_transpose(image)
                limit = {"icon": 1024, "wall": 1280, "brand": 2000, "message": 4096}[purpose]
                image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
                image = image.convert("RGBA" if image.mode in ("RGBA", "LA", "P") else "RGB")
                # Discord documents PNG/JPG/GIF for server icons, so WEBP icons become PNG.
                kind = {"icon": "png", "wall": "webp", "brand": "webp"}.get(purpose, kind)
                buffer = io.BytesIO()
                if kind == "jpg":
                    image.convert("RGB").save(buffer, "JPEG", quality=90, optimize=True)
                elif kind == "webp":
                    image.save(buffer, "WEBP", quality=86)
                else:
                    image.save(buffer, "PNG")
                width, height, out = image.width, image.height, buffer.getvalue()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, KeyError,
            Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ApiError(422, "BAD_IMAGE", "That file isn't a readable PNG, JPG, WEBP or GIF image.") from None
    if len(out) > MAX_UPLOAD:
        raise ApiError(413, "TOO_LARGE", "That image is larger than 8 MB.")
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", filename.rsplit(".", 1)[0]).strip("-")[:40] or "image"
    return CleanImage(out, _MIME[kind], f"{stem}.{kind}", width, height)


async def clean_image(data: bytes, filename: str, purpose: str) -> CleanImage:
    if not data:
        raise ApiError(422, "BAD_IMAGE", "That file is empty.")
    if len(data) > MAX_UPLOAD:
        raise ApiError(413, "TOO_LARGE", "Images can be up to 8 MB.")
    return await asyncio.to_thread(_process, data, filename, purpose)
