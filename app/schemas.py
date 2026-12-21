"""Pydantic v2 schemas: API boundaries and the LLM output contract (LeadQuery)."""
from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=200)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str | None = None
    credits: int
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------------------------------------------------------------------------
# Jobs / Leads
# ---------------------------------------------------------------------------
class JobCreate(BaseModel):
    query: str = Field(min_length=5, max_length=500)


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: str
    stage: str | None = None
    progress: int
    query_raw: str
    stats: dict | None = None
    created_at: datetime


class JobDetail(JobOut):
    error: str | None = None
    query_plan: dict | None = None
    cost_credits: int | None = None
    output_dir: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None


class LeadOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int | None = None
    name: str | None = None
    phone: str | None = None
    rating: Decimal | None = None
    reviews: int | None = None
    city: str | None = None
    state: str | None = None
    website: str | None = None
    email: str | None = None
    data: dict
    verification: dict | None = None
    score: Decimal | None = None


class HealthOut(BaseModel):
    ok: bool
    db: bool
    redis: bool


# ---------------------------------------------------------------------------
# LeadQuery — the LLM output contract (validated; reject otherwise)
# ---------------------------------------------------------------------------
class LeadQueryFilters(BaseModel):
    min_rating: float | None = None
    min_reviews: int = 0
    no_website: bool | None = None
    categories_include: list[str] = Field(default_factory=list)
    categories_exclude: list[str] = Field(default_factory=list)


class LeadQuery(BaseModel):
    search_terms: list[str] = Field(min_length=1, max_length=5)
    location: str = Field(min_length=1, max_length=200)
    filters: LeadQueryFilters = Field(default_factory=LeadQueryFilters)
    fields: list[str] = Field(default_factory=list)
    count: int = Field(default=30, ge=1, le=200)
    sort: str = Field(default="rating_desc")

    @model_validator(mode="after")
    def _check_sort(self) -> LeadQuery:
        if self.sort not in {"rating_desc", "reviews_desc", "relevance"}:
            self.sort = "rating_desc"
        return self
