"""Enqueue a lead job onto the ARQ queue (graceful when Redis is unavailable)."""
from __future__ import annotations

import dataclasses

import structlog
from arq import create_pool
from arq.connections import RedisSettings

from app.config import Settings

logger = structlog.get_logger()


async def enqueue_run_lead_job(job_id: str, settings: Settings) -> bool:
    """Best-effort enqueue: log and return False if Redis is unreachable."""
    try:
        redis_settings = dataclasses.replace(
            RedisSettings.from_dsn(settings.redis_url),
            conn_retries=1,  # fail fast when Redis is down
            conn_retry_delay=0,
        )
        pool = await create_pool(redis_settings)
    except Exception as exc:  # noqa: BLE001
        logger.warning("enqueue_redis_unavailable", job_id=job_id, error=str(exc))
        return False
    try:
        await pool.enqueue_job("run_lead_job", job_id)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("enqueue_failed", job_id=job_id, error=str(exc))
        return False
    finally:
        await pool.aclose()
