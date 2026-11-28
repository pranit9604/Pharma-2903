"""Login with account lockout, and re-authentication for electronic signatures.

PBKDF2 is deliberately slow (about 0.3 s), so it runs in a worker thread and
doesn't block the event loop.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AuthenticationError, ForbiddenError
from app.core.security import DUMMY_HASH, create_access_token, verify_password
from app.models import AppUser
from app.schemas.auth import TokenOut, UserOut

log = logging.getLogger("app.auth")
_settings = get_settings()

_INVALID = "Invalid username or password"


def user_out(u: AppUser) -> UserOut:
    return UserOut(username=u.username, full_name=u.full_name, role=u.role, site_code=u.site_code)


async def _register_failure(session: AsyncSession, user: AppUser, now: datetime) -> None:
    user.failed_login_attempts += 1
    if user.failed_login_attempts >= _settings.max_failed_logins:
        user.locked_until = now + timedelta(minutes=_settings.lockout_minutes)
        user.failed_login_attempts = 0
        log.warning("Account %s locked after repeated failed authentication", user.username)
    await session.commit()


def _ensure_not_locked(user: AppUser, now: datetime) -> None:
    if user.locked_until and user.locked_until > now:
        raise AuthenticationError(
            f"Account locked after {_settings.max_failed_logins} failed attempts. "
            f"Try again after {user.locked_until:%H:%M} UTC."
        )


async def login(session: AsyncSession, username: str, password: str) -> TokenOut:
    now = datetime.now(UTC)
    user = await session.get(AppUser, username)

    if user is None:
        await asyncio.to_thread(verify_password, password, DUMMY_HASH)  # equalise timing
        log.info("Failed login for unknown user %r", username)
        raise AuthenticationError(_INVALID)

    _ensure_not_locked(user, now)

    ok = await asyncio.to_thread(verify_password, password, user.password_hash)
    if not ok or not user.is_active:
        if user.is_active:
            await _register_failure(session, user, now)
        log.info("Failed login for %s", username)
        raise AuthenticationError(_INVALID)

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    await session.commit()

    token, ttl = create_access_token(
        username=user.username, role=user.role, site_code=user.site_code, full_name=user.full_name
    )
    log.info("Login %s (%s)", user.username, user.role)
    return TokenOut(access_token=token, expires_in=ttl, user=user_out(user))


async def verify_signature(session: AsyncSession, username: str, password: str) -> AppUser:
    """21 CFR 11.200: a signing action requires re-entering the password, even mid-session.

    Failed signatures count toward account lockout, the same as failed logins.
    """
    now = datetime.now(UTC)
    user = await session.get(AppUser, username)
    if user is None or not user.is_active:
        raise AuthenticationError("Account is no longer active")
    _ensure_not_locked(user, now)
    if not await asyncio.to_thread(verify_password, password, user.password_hash):
        await _register_failure(session, user, now)
        raise ForbiddenError("Electronic signature failed: incorrect password")
    return user
