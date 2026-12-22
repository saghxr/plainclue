"""Shared pytest fixtures: isolated sqlite DB + FastAPI TestClient."""
from __future__ import annotations

import os

# Configure environment BEFORE importing app modules.
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///./test_plainclue.db")
os.environ.setdefault("APP_SECRET", "test-secret-test-secret-test-secret-test-sec")
os.environ.setdefault("MOCK_LLM", "1")
os.environ.setdefault("MOCK_APIFY", "1")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
os.environ.setdefault("CORS_ORIGINS", "*")

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import Settings, set_settings
from app.db import Base, get_session
from app.main import create_app


@pytest_asyncio.fixture(autouse=True)
async def _enqueue_ok(monkeypatch):
    """Tests exercise the API, not the queue: POST /jobs must not hit Redis.

    The enqueue-failure path (503 + refund) has its own dedicated test which
    re-patches the same target.
    """
    from app.api import jobs as jobs_api

    async def _ok(*_args, **_kwargs) -> bool:
        return True

    monkeypatch.setattr(jobs_api, "enqueue_run_lead_job", _ok)


@pytest_asyncio.fixture
async def client(tmp_path):
    url = f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    settings = Settings(
        database_url=url,
        app_secret="test-secret-test-secret-test-secret-test-sec",
        mock_llm=True,
        mock_apify=True,
        redis_url="redis://localhost:6379/0",
    )
    set_settings(settings)

    engine = create_async_engine(url)
    sessionmaker = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async def _override():
        async with sessionmaker() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = _override

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    await engine.dispose()
