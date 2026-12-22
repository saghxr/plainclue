"""Background pipeline orchestrator (Stage 1-6).

`run_lead_job` is registered with ARQ. It drives: PLAN -> SCRAPE -> FILTER ->
VERIFY -> SCORE -> DELIVER, updating the Job row as it goes and refunding credits
on failure.
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal

import structlog
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_sessionmaker, init_db
from app.models import Job, Lead, User
from app.schemas import LeadQuery
from app.services.apify import ApifyError, run_apify_detailed
from app.services.credits import refund_credits
from app.services.deliver import email_ready, write_outputs
from app.services.filters import filter_places
from app.services.planner import PlannerError, plan_query
from app.services.scorer import score_and_sort
from app.services.verifier import verify_leads

logger = structlog.get_logger()


def _now() -> datetime:
    return datetime.now(UTC)


def _dec(value):
    if value is None:
        return None
    return Decimal(str(value))


def _set_stage(job: Job, stage: str, progress: int) -> None:
    """Advance both `status` (spec enum) and `stage` to the same milestone."""
    job.status = stage
    job.stage = stage
    job.progress = progress


def _scrub(text: str) -> str:
    """Remove configured secrets from any text headed for logs or job.error."""
    s = get_settings()
    for secret in (s.apify_token, s.llm_api_key, s.resend_api_key):
        if secret and len(secret) >= 6:
            text = text.replace(secret, "***")
    return text


async def _fail(session: AsyncSession, jid: uuid.UUID, user: User | None, error: str, log) -> None:
    """Persist a failed job, drop partial leads, refund held credits (rollback-safe)."""
    try:
        await session.rollback()
        job = await session.get(Job, jid)
        if job is None:
            return
        job.status = "failed"
        job.error = _scrub(error)[:2000]
        job.finished_at = _now()
        # a failed job must not expose leads (credits were refunded)
        await session.execute(delete(Lead).where(Lead.job_id == jid))
        await session.commit()
        if user is not None and job.cost_credits:
            await refund_credits(session, user, job.cost_credits, jid)
            await session.commit()
    except Exception:  # noqa: BLE001 — never mask the original failure
        log.exception("job_fail_persist_error")


async def run_lead_job(ctx: dict, job_id: str) -> None:
    structlog.contextvars.bind_contextvars(job_id=job_id)
    log = logger.bind(job_id=job_id)

    init_db()
    jid = uuid.UUID(job_id)

    async with get_sessionmaker()() as session:
        job = await session.get(Job, jid)
        if job is None:
            log.error("job_not_found")
            return
        if job.status in ("succeeded", "failed"):
            # idempotency guard: ARQ may redeliver after a crash/retry
            log.info("job_already_terminal", status=job.status)
            return
        user = await session.get(User, job.user_id)

        try:
            # ---- STAGE 1: PLAN ----
            _set_stage(job, "planning", 5)
            job.started_at = _now()
            await session.commit()

            if job.query_plan:
                plan = LeadQuery.model_validate(job.query_plan)
            else:
                plan = await plan_query(job.query_raw, get_settings())
            job.query_plan = plan.model_dump()
            job.progress = 10
            await session.commit()

            # ---- STAGE 2: SCRAPE ----
            _set_stage(job, "scraping", 20)
            await session.commit()
            raw_places, apify_meta = await run_apify_detailed(plan, get_settings())
            stats: dict = {"scraped": len(raw_places), "apify": apify_meta}
            job.stats = dict(stats)
            await session.commit()

            # ---- STAGE 3: FILTER ----
            _set_stage(job, "processing", 40)
            filtered = filter_places(raw_places, plan, stats)
            job.stats = dict(stats)
            await session.commit()

            # ---- STAGE 4: VERIFY ----
            _set_stage(job, "verifying", 60)
            verified = await verify_leads(filtered, get_settings())
            await session.commit()

            # ---- STAGE 5: SCORE ----
            _set_stage(job, "scoring", 80)
            scored, final_stats = score_and_sort(verified, plan)
            stats.update(final_stats)
            # idempotent re-runs (ARQ redelivery) must not duplicate leads
            await session.execute(delete(Lead).where(Lead.job_id == jid))
            for i, lead in enumerate(scored):
                session.add(
                    Lead(
                        job_id=jid,
                        position=i + 1,
                        name=lead.get("name"),
                        phone=lead.get("phone"),
                        rating=_dec(lead.get("rating")),
                        reviews=lead.get("reviews"),
                        city=lead.get("city"),
                        state=lead.get("state"),
                        website=lead.get("website"),
                        email=lead.get("email"),
                        data=lead.get("data", {}),
                        verification=lead.get("verification"),
                        score=_dec(lead.get("score")),
                    )
                )
            job.stats = dict(stats)
            await session.commit()

            # ---- STAGE 6: DELIVER ----
            _set_stage(job, "delivering", 90)
            out_dir = write_outputs(job_id, scored, get_settings())
            job.output_dir = out_dir
            job.status = "succeeded"
            job.stage = "succeeded"  # full mirror on success; failures keep the
            job.progress = 100        # last stage attempted for diagnosis
            job.finished_at = _now()
            await session.commit()

            if user is not None and user.email:
                await email_ready(user.email, job_id, get_settings())

        except (PlannerError, ApifyError) as exc:
            log.error("job_failed_stage", error=_scrub(str(exc)))
            await _fail(session, jid, user, str(exc), log)
        except Exception as exc:  # noqa: BLE001
            log.error("job_failed", error=_scrub(str(exc)), exc_info=True)
            await _fail(session, jid, user, str(exc), log)

    structlog.contextvars.clear_contextvars()
