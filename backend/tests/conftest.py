"""Integration-test fixtures.

These tests need the seeded database (Docker or devdb). Each test runs inside
one outer transaction that is rolled back at the end. The API's own commits
become SAVEPOINT releases, so the tests can recall batches and write audit
rows without changing the seed data.

    TEST_DATABASE_URL=postgresql+asyncpg://postgres:postgres@127.0.0.1:55432/postgres?ssl=disable
"""

import asyncio
import os
import re
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.deps import get_session_factory
from app.core.config import get_settings
from app.core.security import Role, create_access_token
from app.main import app

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL", get_settings().database_url)

# Seeded accounts (backend/db/init/04_seed.sql)
USERS = {
    "dr.chen@nyc01": ("Dr. Michael Chen", Role.INVESTIGATOR, "US-NYC-01"),
    "dr.okafor@lon01": ("Dr. Grace Okafor", Role.INVESTIGATOR, "GB-LON-01"),
    "qa.release@sponsor": ("Priya Nair", Role.QA_MANAGER, None),
    "auditor@regulator": ("Daniel Moore", Role.AUDITOR, None),
}
_SEED = (Path(__file__).parents[1] / "db" / "init" / "04_seed.sql").read_text(encoding="utf-8")
DEMO_PASSWORD = re.search(r"password is: (\S+)", _SEED).group(1)


def auth(username: str) -> dict[str, str]:
    """Bearer header for a seeded user. The token is minted directly, which skips the slow PBKDF2 login."""
    name, role, site = USERS[username]
    token, _ = create_access_token(username=username, role=role, site_code=site, full_name=name)
    return {"Authorization": f"Bearer {token}"}


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def connection() -> AsyncIterator[AsyncConnection]:
    """One connection for the whole run. It's faster, and devdb's PGlite server copes
    badly with a disconnect followed by a reconnect."""
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    try:
        conn = await engine.connect()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Database not reachable at {TEST_DATABASE_URL}: {exc}")
    yield conn
    try:
        # PGlite's socket server may never acknowledge a disconnect. Real Postgres does.
        await asyncio.wait_for(conn.close(), timeout=3)
        await asyncio.wait_for(engine.dispose(), timeout=3)
    except TimeoutError:
        pass


@pytest_asyncio.fixture(loop_scope="session")
async def client(connection: AsyncConnection) -> AsyncIterator[AsyncClient]:
    outer = await connection.begin()
    factory = async_sessionmaker(bind=connection, expire_on_commit=False, autoflush=False,
                                 join_transaction_mode="create_savepoint")
    app.dependency_overrides[get_session_factory] = lambda: factory
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            yield c
    finally:
        app.dependency_overrides.clear()
        await outer.rollback()
