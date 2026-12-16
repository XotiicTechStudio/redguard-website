"""Public reviews: anyone may write one, only approved ones are shown."""
from __future__ import annotations

import hashlib
import hmac
import re
import time
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from ..authentication.permissions import Actor
from ..authentication.sessions import check_origin, require
from ..errors import ApiError, not_found
from ..models.requests import ReviewModerate, ReviewReply, ReviewSubmit
from ..security.crypto import client_ip, keyed_hash, new_token
from ..security.events import record_security_event
from ..services.audit import audit
from ..services.privacy import refuse_admin_names
from ..state import State, get_state

router = APIRouter(prefix="/api", tags=["reviews"])
MIN_FILL_SECONDS, MAX_FILL_SECONDS = 3, 7200
_LINK = re.compile(r"https?://|www\.|discord\.gg|\.com\b|\.ru\b", re.I)


def make_form_token(state: State, now: float | None = None) -> str:
    stamp, nonce = str(int(now or time.time())), new_token()[:16]
    return f"{stamp}.{nonce}.{keyed_hash(state.settings, 'review-form', stamp + nonce).hex()[:32]}"


def check_form_token(state: State, token: str) -> None:
    try:
        stamp, nonce, mac = token.split(".")
        age = time.time() - int(stamp)
    except ValueError:
        raise ApiError(422, "FORM_EXPIRED", "This form expired. Please open it again.") from None
    expected = keyed_hash(state.settings, "review-form", stamp + nonce).hex()[:32]
    if not hmac.compare_digest(mac.encode(), expected.encode()) or age > MAX_FILL_SECONDS:
        raise ApiError(422, "FORM_EXPIRED", "This form expired. Please open it again.")
    if age < MIN_FILL_SECONDS:
        raise ApiError(422, "TOO_FAST", "That was suspiciously fast. Take a breath and send it again.")


@router.get("/public/reviews/token")
async def form_token(state: State = Depends(get_state)):
    return {"token": make_form_token(state)}


@router.get("/public/reviews")
async def public_reviews(page: int = Query(1, ge=1, le=500), state: State = Depends(get_state)):
    # No average on purpose: with only one possible rating it would look like a score that it isn't.
    count = await state.pool.fetchval("SELECT count(*) FROM reviews WHERE status = 'approved'")
    rows = await state.pool.fetch("SELECT id, display_name, rating, body, created_at, reply, replied_at FROM reviews WHERE status = 'approved' "
                                  "ORDER BY created_at DESC LIMIT 6 OFFSET $1", (page - 1) * 6)
    return {"count": count, "page": page,
            "items": [{"id": str(r["id"]), "display_name": r["display_name"], "rating": r["rating"], "body": r["body"],
                       "created_at": r["created_at"].date().isoformat(),
                       # who answered is never sent: the page signs every answer the same way
                       "reply": {"body": r["reply"], "created_at": r["replied_at"].date().isoformat()} if r["reply"] else None} for r in rows]}


@router.post("/public/reviews", status_code=201)
async def submit_review(body: ReviewSubmit, request: Request, state: State = Depends(get_state)):
    check_origin(state, request)
    sender = keyed_hash(state.settings, "review-sender", client_ip(state.settings, request))
    if body.website:                         # a bot filled in the hidden field; don't tell it
        await record_security_event(state, "review_spam", sender.hex()[:24], {"reason": "honeypot"})
        return {"ok": True}
    check_form_token(state, body.form_token)
    if len(_LINK.findall(body.body + " " + body.display_name)) > 0:
        raise ApiError(422, "NO_LINKS", "Reviews can't contain links.")
    state.limiter.hit(f"review:{sender.hex()}", 3, 3600)
    waiting = await state.pool.fetchval("SELECT count(*) FROM reviews WHERE sender_hash = $1 AND status = 'pending'", sender)
    if waiting >= 2:
        raise ApiError(409, "ALREADY_WAITING", "Your earlier reviews are still waiting for approval.")
    normalized = " ".join(re.sub(r"\W+", " ", body.body.lower()).split())
    added = await state.pool.fetchval(
        "INSERT INTO reviews (display_name, rating, body, content_hash, sender_hash) VALUES ($1,$2,$3,$4,$5) "
        "ON CONFLICT (content_hash) DO NOTHING RETURNING id",
        body.display_name, body.rating, body.body, hashlib.sha256(normalized.encode()).digest(), sender)
    if added is None:
        raise ApiError(409, "DUPLICATE", "Someone already sent exactly this review.")
    state.hub.to_admins("notification")
    return {"ok": True}


def _admin_row(r) -> dict:
    return {"id": str(r["id"]), "display_name": r["display_name"], "rating": r["rating"], "body": r["body"],
            "status": r["status"], "created_at": r["created_at"].isoformat(), "reply": r["reply"],
            "moderated_at": r["moderated_at"].isoformat() if r["moderated_at"] else None}


@router.get("/reviews")
async def list_reviews(status: Literal["pending", "approved", "rejected"] = "pending", page: int = Query(1, ge=1, le=500),
                       _: Actor = Depends(require("reviews.moderate")), state: State = Depends(get_state)):
    rows = await state.pool.fetch("SELECT * FROM reviews WHERE status = $1 ORDER BY created_at DESC LIMIT 25 OFFSET $2",
                                  status, (page - 1) * 25)
    counts = {r["status"]: r["n"] for r in await state.pool.fetch("SELECT status, count(*) AS n FROM reviews GROUP BY 1")}
    return {"items": [_admin_row(r) for r in rows], "counts": {k: counts.get(k, 0) for k in ("pending", "approved", "rejected")}}


@router.put("/reviews/{review_id}")
async def moderate(review_id: UUID, body: ReviewModerate, actor: Actor = Depends(require("reviews.moderate")),
                   state: State = Depends(get_state)):
    if body.status == "approved":
        text = await state.pool.fetchval("SELECT display_name || ' ' || body FROM reviews WHERE id = $1", review_id)
        await refuse_admin_names(state, text or "")
    row = await state.pool.fetchrow("UPDATE reviews SET status = $2, moderated_by = $3, moderated_at = now() "
                                    "WHERE id = $1 RETURNING *", review_id, body.status, actor.id)
    if row is None:
        raise not_found("That review")
    await audit(state, "review.moderate", "system", actor=actor, resource_id=str(review_id), resource_name=row["display_name"],
                after={"status": body.status}, result=f"Review {body.status}")
    state.hub.to_public("reviews")
    return _admin_row(row)


@router.put("/reviews/{review_id}/reply")
async def reply(review_id: UUID, body: ReviewReply, actor: Actor = Depends(require("reviews.moderate")), state: State = Depends(get_state)):
    """Answer in public, without a name. Empty removes the answer."""
    text = body.reply or None
    if text:
        await refuse_admin_names(state, text)
    row = await state.pool.fetchrow("UPDATE reviews SET reply = $2, replied_by = $3, replied_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END "
                                    "WHERE id = $1 RETURNING *", review_id, text, actor.id if text else None)
    if row is None:
        raise not_found("That review")
    await audit(state, "review.reply", "system", actor=actor, resource_id=str(review_id), resource_name=row["display_name"],
                after={"reply": text}, result="Answered a review" if text else "Removed the answer to a review")
    state.hub.to_public("reviews")
    return _admin_row(row)


@router.delete("/reviews/{review_id}")
async def delete_review(review_id: UUID, actor: Actor = Depends(require("reviews.moderate")), state: State = Depends(get_state)):
    row = await state.pool.fetchrow("DELETE FROM reviews WHERE id = $1 RETURNING display_name", review_id)
    if row is None:
        raise not_found("That review")
    await audit(state, "review.delete", "system", actor=actor, resource_id=str(review_id), resource_name=row["display_name"],
                result="Review deleted")
    state.hub.to_public("reviews")
    return {"ok": True}
