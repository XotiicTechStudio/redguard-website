"""Administrators are never named on the public page."""
from __future__ import annotations

import re

from ..errors import ApiError
from ..state import State


async def refuse_admin_names(state: State, text: str) -> None:
    for row in await state.pool.fetch("SELECT discord_id, username FROM admins"):
        name = (row["username"] or "").strip()
        named = len(name) >= 3 and re.search(rf"(?<!\w){re.escape(name)}(?!\w)", text, re.I)
        if named or str(row["discord_id"]) in text:
            raise ApiError(409, "NAMES_ADMIN", "This names you or one of your administrators, so it can't go on the public page.")
