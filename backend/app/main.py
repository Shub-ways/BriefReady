from fastapi import FastAPI

from app.config import Settings
from app.contracts import (
    AnalysisRequest,
    AnalysisResponse,
    ErrorCode,
    ErrorResponse,
    HealthResponse,
)
from app.errors import ServiceError, install_error_handlers
from app.limits import AnalysisGate, BodySizeLimit
from app.pipeline import analyze
from app.provider import AIProvider, GeminiProvider

VERSION = "0.2.0"


def create_app(settings: Settings, provider: AIProvider | None) -> FastAPI:
    app = FastAPI(title="BriefReady API", version=VERSION)
    app.add_middleware(BodySizeLimit)
    install_error_handlers(app)
    gate = AnalysisGate(
        settings.max_concurrent_analyses,
        settings.analyses_per_minute,
        settings.analyses_per_day,
    )

    @app.get("/api/health")
    def health() -> HealthResponse:
        """Liveness only: it says nothing about AI provider access."""
        return HealthResponse(status="ok", service="briefready-api", version=VERSION)

    @app.post(
        "/api/analyze",
        responses={422: {"model": ErrorResponse}, "default": {"model": ErrorResponse}},
    )
    async def analyze_request(request: AnalysisRequest) -> AnalysisResponse:
        """Analyse a client request. Makes at most two AI calls and stores nothing."""
        if provider is None:
            raise ServiceError(ErrorCode.PROVIDER_NOT_CONFIGURED)
        async with gate.slot():
            return await analyze(request.original_text, provider)

    return app


def _provider_from(settings: Settings) -> GeminiProvider | None:
    key = settings.gemini_api_key.get_secret_value().strip() if settings.gemini_api_key else ""
    if not key:
        return None
    return GeminiProvider(
        key,
        settings.gemini_model,
        settings.provider_timeout_seconds,
    )


_settings = Settings()
app = create_app(_settings, _provider_from(_settings))
