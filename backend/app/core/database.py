"""Async engine/session plus audit-user propagation.

Every transaction a session opens runs
    SELECT set_config('app.current_user', <user>, true)
first. The PL/pgSQL audit trigger reads that setting, so each audit_logs row
names the end user and not only the shared `pharma_app` database role.
`is_local = true` scopes the setting to the transaction, so it can never
leak to the next request that borrows the same pooled connection.
"""

from collections.abc import AsyncIterator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

AUDIT_USER_KEY = "audit_user"

_settings = get_settings()

engine: AsyncEngine = create_async_engine(
    _settings.database_url,
    echo=_settings.sql_echo,
    pool_pre_ping=True,
    pool_size=_settings.db_pool_size,
    max_overflow=_settings.db_max_overflow,
)

SessionFactory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


def install_audit_hook(session: AsyncSession) -> None:
    @event.listens_for(session.sync_session, "after_begin")
    def _set_audit_user(sync_session, transaction, connection):  # noqa: ANN001
        user = sync_session.info.get(AUDIT_USER_KEY) or "system"
        connection.execute(text("SELECT set_config('app.current_user', :u, true)"), {"u": user})


async def session_scope(audit_user: str, factory: async_sessionmaker = SessionFactory) -> AsyncIterator[AsyncSession]:
    async with factory() as session:
        session.info[AUDIT_USER_KEY] = audit_user
        install_audit_hook(session)
        yield session
