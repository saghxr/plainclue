"""Application configuration loaded from environment / .env.

Every external credential (DB, Redis, Apify, LLM, Resend) comes from the
environment so secrets are never hardcoded. See `.env.example`.
"""
from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # App
    app_name: str = "PlainClue"
    app_secret: str = "change-me-in-production"
    debug: bool = False

    # Database / Redis
    database_url: str = "sqlite+aiosqlite:///./plainclue.db"
    redis_url: str = "redis://localhost:6379/0"

    # Auth / JWT
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24  # 1 day

    # Apify (Google Places crawler)
    apify_token: str = ""
    apify_max_charge_usd: float = 2.0

    # LLM (OpenAI-compatible chat completions)
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"

    # Email (Resend, optional — feature off when key empty)
    resend_api_key: str = ""
    # plain address; delivery wraps it as "Leads <{FROM_EMAIL}>" per spec
    from_email: str = "leads@plainclue.app"
    # public origin for links inside notification emails ("" -> relative link)
    public_base_url: str = ""

    # CORS
    cors_origins: str = "*"

    # Feature flags (allow full pipeline to run with zero external keys)
    mock_llm: bool = False
    mock_apify: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        if self.cors_origins.strip() == "*":
            return ["*"]
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


_settings: Settings | None = None


def get_settings() -> Settings:
    """Return a process-wide cached Settings instance."""
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings


def set_settings(settings: Settings) -> None:
    """Override the cached settings (used by tests)."""
    global _settings
    _settings = settings
