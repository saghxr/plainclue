"""Background pipeline orchestrator.

`run_lead_job` drives the six stages (plan → scrape → filter → verify → score →
deliver). The full implementation lands in M2; this stub lets the worker import
and the Docker Compose target resolve before the pipeline is wired up.
"""
from __future__ import annotations

import structlog

logger = structlog.get_logger()


async def run_lead_job(ctx: dict, job_id: str) -> None:
    """Run the full lead-generation pipeline for `job_id`.

    Stages 1-6 are implemented in milestone M2.
    """
    raise NotImplementedError("run_lead_job is implemented in milestone M2")
