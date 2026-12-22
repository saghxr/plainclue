"""FastAPI application factory, router mounting and /healthz."""
from __future__ import annotations

from contextlib import asynccontextmanager

import structlog
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import auth as auth_router
from app.api import jobs as jobs_router
from app.config import get_settings
from app.db import get_session, init_db
from app.redis_client import redis_ping
from app.schemas import HealthOut

logger = structlog.get_logger()


def configure_logging() -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.format_exc_info,  # render exc_info safely
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(20),
        cache_logger_on_first_use=True,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    init_db(settings)
    logger.info("startup", database_url=settings.database_url)
    # production-safety guards: never run silently insecure or silently mocked
    if settings.app_secret == "change-me-in-production":
        logger.warning("insecure_default_app_secret", hint="set APP_SECRET")
    if settings.mock_llm:
        logger.warning("mock_llm_enabled", hint="rule-based planner; set MOCK_LLM=0 for OpenAI")
    if settings.mock_apify:
        logger.warning("mock_apify_enabled", hint="fake places; set MOCK_APIFY=0 for real Apify")
    if not settings.mock_llm and not settings.llm_api_key:
        logger.warning("llm_api_key_missing", hint="planning will fail until LLM_API_KEY is set")
    if not settings.mock_apify and not settings.apify_token:
        logger.warning("apify_token_missing", hint="scraping will fail until APIFY_TOKEN is set")
    yield
    # Engine disposal is handled at process exit; nothing to await here.


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()
    app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)

    origins = settings.cors_origin_list
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials="*" not in origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth_router.router, prefix="/api/v1")
    app.include_router(jobs_router.router, prefix="/api/v1")

    @app.get("/api/v1/healthz", response_model=HealthOut, tags=["health"])
    @app.get("/healthz", response_model=HealthOut, tags=["health"], include_in_schema=False)
    async def healthz(session=Depends(get_session)) -> HealthOut:
        db_ok = False
        try:
            await session.execute(text("select 1"))
            db_ok = True
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning("health_db_failed", error=str(exc))
        redis_ok = await redis_ping()
        return HealthOut(ok=db_ok and redis_ok, db=db_ok, redis=redis_ok)

    return app


app = create_app()
