"""Password hashing (PBKDF2-SHA256, stdlib only) and JWT access tokens."""

import base64
import hashlib
import hmac
import logging
import secrets
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any

import jwt

from app.core.config import get_settings

log = logging.getLogger(__name__)
_settings = get_settings()

if _settings.jwt_secret.startswith("dev-only"):
    log.warning("JWT_SECRET is the insecure development default. Set JWT_SECRET in backend/.env.")


class Role(StrEnum):
    INVESTIGATOR = "INVESTIGATOR"   # site doctor: enrols patients, records vitals (own site only)
    QA_MANAGER = "QA_MANAGER"       # sponsor QA: supply chain, batch recall (e-signed), audit review
    AUDITOR = "AUDITOR"             # regulator/monitor: read-only, including the audit trail


# ----------------------------------------------------------------- passwords
_ALGO = "pbkdf2_sha256"
_ITERATIONS = 600_000  # OWASP 2023 recommendation for PBKDF2-HMAC-SHA256


def hash_password(password: str, *, iterations: int = _ITERATIONS) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    return f"{_ALGO}${iterations}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algo, iterations, salt_b64, hash_b64 = encoded.split("$")
        if algo != _ALGO:
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt_b64), int(iterations))
        return hmac.compare_digest(dk, base64.b64decode(hash_b64))
    except (ValueError, TypeError):
        return False


# Verified against when the username doesn't exist, so response time doesn't reveal valid usernames.
DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


# --------------------------------------------------------------------- JWTs
def create_access_token(*, username: str, role: Role, site_code: str | None, full_name: str) -> tuple[str, int]:
    now = datetime.now(UTC)
    ttl = timedelta(minutes=_settings.access_token_minutes)
    claims = {
        "sub": username,
        "role": role.value,
        "site": site_code,
        "name": full_name,
        "iat": now,
        "nbf": now,
        "exp": now + ttl,
        "jti": secrets.token_hex(8),
    }
    token = jwt.encode(claims, _settings.jwt_secret, algorithm=_settings.jwt_algorithm)
    return token, int(ttl.total_seconds())


def decode_access_token(token: str) -> dict[str, Any]:
    """Raises jwt.PyJWTError for invalid, expired or tampered tokens."""
    return jwt.decode(
        token,
        _settings.jwt_secret,
        algorithms=[_settings.jwt_algorithm],
        options={"require": ["sub", "exp", "iat", "role"]},
    )
