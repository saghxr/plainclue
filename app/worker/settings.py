"""ARQ worker configuration.

The `run_lead_job` task is registered here. ARQ's CLI reads this module when
the worker starts (`arq app.worker.settings.WorkerSettings`). On arq >= 0.26 a
settings object is a plain class whose attributes map to `arq.worker.Worker`
keyword arguments.
"""
from __future__ import annotations

import structlog
from arq.connections import RedisSettings

from app.config import get_settings
from app.worker.tasks import run_lead_job

structlog.get_logger().info("worker_settings_loading")


class WorkerSettings:
    functions = [run_lead_job]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    max_jobs = 4
    job_timeout = 60 * 60  # a full pipeline run can take a while
    keep_result = 86400
    retry_jobs = True
