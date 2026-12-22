"""Job endpoints: create, list, get, leads, download."""
from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import get_settings
from app.db import get_session
from app.models import Job, Lead, User
from app.schemas import JobCreate, JobDetail, JobOut, LeadOut
from app.services.credits import hold_credits, refund_credits
from app.services.planner import plan_query
from app.worker.enqueue import enqueue_run_lead_job

router = APIRouter(prefix="/jobs", tags=["jobs"])


async def _get_owned_job(job_id: str, user: User, session: AsyncSession) -> Job:
    try:
        jid = uuid.UUID(job_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="not_found") from exc
    job = await session.get(Job, jid)
    if job is None or job.user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    return job


@router.post("", status_code=202, response_model=JobOut)
async def create_job(
    body: JobCreate,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> JobOut:
    raw = body.query
    settings = get_settings()

    # Stage 1 (plan) happens up-front so we can fail fast on a bad query.
    try:
        plan = await plan_query(raw, settings)
    except Exception as exc:  # noqa: BLE001 — any planner failure -> failed job
        job = Job(user_id=user.id, status="failed", query_raw=raw, error=str(exc)[:2000])
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return JobOut.model_validate(job)

    cost = min(plan.count, 200)
    if user.credits < cost:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={"error": "insufficient_credits"},
        )

    job = Job(
        user_id=user.id,
        status="queued",
        query_raw=raw,
        query_plan=plan.model_dump(),
        cost_credits=cost,
    )
    session.add(job)
    await session.flush()  # populate job.id for the ledger
    await hold_credits(session, user, cost, job.id)
    await session.commit()
    await session.refresh(job)

    if not await enqueue_run_lead_job(str(job.id), settings):
        # Queue unreachable: never accept a job that cannot run — refund the
        # hold, mark the job failed, and tell the client to retry.
        job.status = "failed"
        job.error = "queue_unavailable: job was not accepted for processing"
        job.finished_at = datetime.now(UTC)
        await refund_credits(session, user, cost, job.id)
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"error": "queue_unavailable"},
        )
    return JobOut.model_validate(job)


@router.get("", response_model=list[JobOut])
async def list_jobs(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[JobOut]:
    result = await session.execute(
        select(Job).where(Job.user_id == user.id).order_by(Job.created_at.desc())
    )
    return [JobOut.model_validate(j) for j in result.scalars().all()]


@router.get("/{job_id}", response_model=JobDetail)
async def get_job(
    job_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> JobDetail:
    job = await _get_owned_job(job_id, user, session)
    return JobDetail.model_validate(job)


@router.get("/{job_id}/leads", response_model=list[LeadOut])
async def get_leads(
    job_id: str,
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[LeadOut]:
    await _get_owned_job(job_id, user, session)  # ownership / existence check
    result = await session.execute(
        select(Lead)
        .where(Lead.job_id == uuid.UUID(job_id))
        .order_by(Lead.score.desc().nullslast())
        .limit(limit)
        .offset(offset)
    )
    return [LeadOut.model_validate(lead) for lead in result.scalars().all()]


@router.get("/{job_id}/download")
async def download(
    job_id: str,
    format: str = Query("xlsx", pattern="^(csv|xlsx)$"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    job = await _get_owned_job(job_id, user, session)
    if job.status != "succeeded" or not job.output_dir:
        raise HTTPException(status_code=409, detail="job_not_ready")
    path = f"{job.output_dir}/leads.{format}"
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="file_not_found")
    media = "text/csv" if format == "csv" else (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    return FileResponse(path, media_type=media, filename=f"leads.{format}")
