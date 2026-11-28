"""Domain exceptions and translation of PostgreSQL errors into HTTP responses.

The database is the last line of defence (CHECK constraints, FKs, triggers).
If a request gets past Pydantic but breaks a database rule, the client gets
a clean 4xx response rather than a 500.
"""

import logging

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

log = logging.getLogger(__name__)


class DomainError(Exception):
    status_code = status.HTTP_400_BAD_REQUEST

    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class NotFoundError(DomainError):
    status_code = status.HTTP_404_NOT_FOUND


class ConflictError(DomainError):
    status_code = status.HTTP_409_CONFLICT


class ValidationError(DomainError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY


class AuthenticationError(DomainError):
    status_code = status.HTTP_401_UNAUTHORIZED


class ForbiddenError(DomainError):
    status_code = status.HTTP_403_FORBIDDEN


# SQLSTATE -> (HTTP status, client-facing prefix)
_SQLSTATE_MAP: dict[str, tuple[int, str]] = {
    "23505": (status.HTTP_409_CONFLICT, "Duplicate record"),
    "23503": (status.HTTP_422_UNPROCESSABLE_ENTITY, "Referenced record does not exist"),
    "23514": (status.HTTP_422_UNPROCESSABLE_ENTITY, "Violates a data-integrity rule"),
    "23502": (status.HTTP_422_UNPROCESSABLE_ENTITY, "Missing required value"),
    "22P02": (status.HTTP_422_UNPROCESSABLE_ENTITY, "Invalid value"),
    "42501": (status.HTTP_403_FORBIDDEN, "Operation not permitted"),
}


def sqlstate_of(exc: DBAPIError) -> str | None:
    orig = exc.orig
    return getattr(orig, "sqlstate", None) or getattr(getattr(orig, "__cause__", None), "sqlstate", None)


def _db_message(exc: DBAPIError) -> str:
    cause = getattr(exc.orig, "__cause__", None) or exc.orig
    return str(cause).strip().splitlines()[0] if str(cause).strip() else type(cause).__name__


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def _domain(_: Request, exc: DomainError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if isinstance(exc, AuthenticationError) else None
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=headers)

    @app.exception_handler(DBAPIError)
    async def _db(_: Request, exc: DBAPIError) -> JSONResponse:
        code = sqlstate_of(exc)
        mapped = _SQLSTATE_MAP.get(code or "")
        if mapped is None:
            log.exception("Unhandled database error (sqlstate=%s)", code)
            return JSONResponse(status_code=500, content={"detail": "Internal database error"})
        http_status, prefix = mapped
        return JSONResponse(status_code=http_status, content={"detail": f"{prefix}: {_db_message(exc)}"})
