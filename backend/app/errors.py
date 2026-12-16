"""One error shape for the whole API: {"error": {"code", "message"}}."""
from __future__ import annotations


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, *, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.retry_after = status, code, message, retry_after


def not_found(what: str) -> ApiError:
    return ApiError(404, "NOT_FOUND", f"{what} was not found.")


def forbidden(message: str = "You don't have permission to do that.") -> ApiError:
    return ApiError(403, "FORBIDDEN", message)
