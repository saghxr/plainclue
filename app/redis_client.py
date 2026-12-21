"""Thin Redis helper used for health checks and ARQ wiring.

Kept separate from the worker so the API (and /healthz) can probe Redis
without importing the heavier task graph.
"""
from __future__ import annotations

import redis.asyncio as aioredis

from app.config import Settings, get_settings


def make_redis(settings: Settings | None = None) -> aioredis.Redis:
    s = settings or get_settings()
    return aioredis.from_url(s.redis_url, decode_responses=True, socket_timeout=3)


async def redis_ping(settings: Settings | None = None) -> bool:
    client: aioredis.Redis | None = None
    try:
        client = make_redis(settings)
        return bool(await client.ping())
    except Exception:
        return False
    finally:
        if client is not None:
            await client.aclose()
