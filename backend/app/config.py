from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Read from environment variables, then from the git-ignored .env at the repo root."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8-sig",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    # Per AI call. An analysis makes at most two.
    provider_timeout_seconds: int = Field(default=45, ge=10, le=120)
    # These limits are per server process and shared by all users.
    max_concurrent_analyses: int = Field(default=2, ge=1, le=20)
    analyses_per_minute: int = Field(default=5, ge=1)
    analyses_per_day: int = Field(default=100, ge=1)
