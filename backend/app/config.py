from pathlib import Path
from typing import Literal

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
    # These limits are in memory, per server process. The first three are shared by everyone.
    max_concurrent_analyses: int = Field(default=2, ge=1, le=20)
    # AI calls, including failed ones. An analysis needs room for two.
    generations_per_minute: int = Field(default=10, ge=2)
    generations_per_day: int = Field(default=120, ge=2)
    client_analyses_per_hour: int = Field(default=10, ge=1)
    client_analyses_per_day: int = Field(default=20, ge=1)
    # Set only behind a proxy that always overwrites this header. See docs/DEPLOYMENT.md.
    client_ip_header: Literal["cf-connecting-ip"] | None = None
    # The compiled web app, served with production settings. Set by the root Dockerfile.
    frontend_dir: Path | None = None
