import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.deps import PublicDb
from app.api.routes import analytics, audit, auth, patients, readings, supply_chain
from app.core.config import get_settings
from app.core.database import engine
from app.core.errors import register_exception_handlers

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await engine.dispose()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Clinical trial data capture, analytics, drug-batch recall and a 21 CFR Part 11-style audit trail.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "Authorization"],
)
register_exception_handlers(app)

api = APIRouter(prefix="/api")
for module in (auth, patients, readings, analytics, supply_chain, audit):
    api.include_router(module.router)


@api.get("/health", tags=["Ops"], summary="Liveness and database connectivity (no auth)")
async def health(db: PublicDb) -> dict[str, str]:
    version = (await db.execute(text("SHOW server_version"))).scalar_one()
    return {"status": "ok", "database": "up", "postgres_version": version}


app.include_router(api)
