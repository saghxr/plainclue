"""Async SQLAlchemy engine + session management.

The engine/sessionmaker are held in module-level holders so they can be
initialised once at app startup (or in tests with a different URL) and reused
by the `get_session` FastAPI dependency.
"""
from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import Settings, get_settings


class Base(DeclarativeBase):
    """Declarative base for all ORM models."""


_engine: AsyncEngine | None = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None


def init_db(settings: Settings | None = None) -> AsyncEngine:
    """Create (or reuse) the engine/sessionmaker for the given settings."""
    global _engine, _sessionmaker
    s = settings or get_settings()
    if _engine is not None and _sessionmaker is not None:
        return _engine
    _engine = create_async_engine(s.database_url, echo=False, future=True)
    _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False, class_=AsyncSession)
    return _engine


def get_engine() -> AsyncEngine:
    if _engine is None:  # pragma: no cover - defensive
        init_db()
    assert _engine is not None
    return _engine


def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    if _sessionmaker is None:  # pragma: no cover - defensive
        init_db()
    assert _sessionmaker is not None
    return _sessionmaker


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async session."""
    async with get_sessionmaker()() as session:
        yield session


async def create_all(settings: Settings | None = None) -> None:
    """Create all tables (used in tests and local bootstrap)."""
    engine = init_db(settings)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def dispose_engine() -> None:
    global _engine, _sessionmaker
    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _sessionmaker = None
