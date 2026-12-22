"""Credit accounting: hold on enqueue, refund on failure."""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CreditLedger, User


async def hold_credits(
    session: AsyncSession, user: User, cost: int, job_id
) -> None:
    """Deduct `cost` from the user and record a job_hold ledger entry.

    Caller is responsible for the insufficient-credits check beforehand.
    """
    user.credits -= cost
    session.add(CreditLedger(user_id=user.id, delta=-cost, reason="job_hold", job_id=job_id))


async def refund_credits(
    session: AsyncSession, user: User, cost: int, job_id
) -> None:
    """Refund `cost` back to the user and record a job_refund ledger entry."""
    if cost <= 0:
        return
    user.credits += cost
    session.add(CreditLedger(user_id=user.id, delta=cost, reason="job_refund", job_id=job_id))
