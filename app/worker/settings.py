"""ARQ worker configuration.

The `run_lead_job` task is registered here. ARQ imports this module when the
worker starts (`arq app.worker.settings.WorkerSettings`).
"""
from __future__ import annotations

import structlog
from arq import WorkerSettings as ArqWorkerSettings
from arq.connections import RedisSettings

from app.config import get_settings
from app.worker.tasks import run_lead_job

structlog.get_logger().info("worker_settings_loading")

_redis = RedisSettings(address=get_settings().redis_url)

WorkerSettings = ArqWorkerSettings(
    functions=[run_lead_job],
    redis_settings=_redis,
    max_jobs=4,
    job_timeout=60 * 60,  # a full pipeline run can take a while
    keep_result=86400,
    retry_jobs=True,
)
