import os

import pytest

from app.config import Settings

LIVE_SETTINGS = Settings()

# Offline tests must not be able to use a real key, even by importing app.main.
os.environ["GEMINI_API_KEY"] = "offline-test-key"


@pytest.fixture
def live_settings() -> Settings:
    if LIVE_SETTINGS.gemini_api_key is None:
        pytest.skip("GEMINI_API_KEY is not set")
    return LIVE_SETTINGS
