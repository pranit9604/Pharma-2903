"""Request dependencies: bearer-token auth, role guards and DB sessions.

Every authenticated request's DB session is tagged with the token's subject,
so the audit trigger records the signed-in user. It can't be spoofed by a header.
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated, Any

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import SessionFactory, session_scope
from app.core.errors import AuthenticationError, ForbiddenError
from app.core.security import Role, decode_access_token
from app.models import AppUser

_bearer = HTTPBearer(auto_error=False, description="Paste the access_token from POST /api/auth/login")


def get_session_factory() -> async_sessionmaker:
    """Overridden in tests to bind sessions to a rolled-back transaction."""
    return SessionFactory


async def get_token_claims(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> dict[str, Any]:
    if creds is None:
        raise AuthenticationError("Not authenticated")
    try:
        return decode_access_token(creds.credentials)
    except jwt.ExpiredSignatureError:
        raise AuthenticationError("Session expired. Please sign in again.") from None
    except jwt.PyJWTError:
        raise AuthenticationError("Invalid authentication token") from None


async def get_db(
    claims: Annotated[dict[str, Any], Depends(get_token_claims)],
    factory: Annotated[async_sessionmaker, Depends(get_session_factory)],
) -> AsyncIterator[AsyncSession]:
    async for session in session_scope(claims["sub"], factory):
        yield session


async def get_public_db(
    factory: Annotated[async_sessionmaker, Depends(get_session_factory)],
) -> AsyncIterator[AsyncSession]:
    """For unauthenticated endpoints (login, health)."""
    async for session in session_scope("system:auth", factory):
        yield session


@dataclass(frozen=True)
class CurrentUser:
    username: str
    full_name: str
    role: Role
    site_code: str | None

    @property
    def signature(self) -> str:
        return f"{self.full_name} ({self.username})"

    def ensure_site(self, site_code: str) -> None:
        """Investigators may only act on their own site's data."""
        if self.site_code is not None and self.site_code != site_code:
            raise ForbiddenError(f"Your account is restricted to site {self.site_code}")


async def get_current_user(
    claims: Annotated[dict[str, Any], Depends(get_token_claims)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CurrentUser:
    # Re-read the account on every request: deactivation and role changes take effect
    # immediately instead of when the token expires.
    user = await db.get(AppUser, claims["sub"])
    if user is None or not user.is_active:
        raise AuthenticationError("Account is disabled")
    return CurrentUser(username=user.username, full_name=user.full_name, role=user.role, site_code=user.site_code)


def require_roles(*roles: Role):
    allowed = ", ".join(r.value for r in roles)

    async def _guard(user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
        if user.role not in roles:
            raise ForbiddenError(f"This action requires one of these roles: {allowed}")
        return user

    return _guard


DbSession = Annotated[AsyncSession, Depends(get_db)]
PublicDb = Annotated[AsyncSession, Depends(get_public_db)]
AnyUser = Annotated[CurrentUser, Depends(get_current_user)]
Investigator = Annotated[CurrentUser, Depends(require_roles(Role.INVESTIGATOR))]
ClinicalReader = Annotated[CurrentUser, Depends(require_roles(Role.INVESTIGATOR, Role.AUDITOR))]
QaManager = Annotated[CurrentUser, Depends(require_roles(Role.QA_MANAGER))]
AuditReader = Annotated[CurrentUser, Depends(require_roles(Role.QA_MANAGER, Role.AUDITOR))]
