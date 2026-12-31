from fastapi import FastAPI, Request

from app.config import Settings
from app.contracts import (
    AnalysisRequest,
    AnalysisResponse,
    ErrorCode,
    ErrorResponse,
    HealthResponse,
)
from app.errors import ServiceError, install_error_handlers
from app.limits import AnalysisGate, BodySizeLimit, MeteredProvider, client_of
from app.pipeline import analyze
from app.provider import AIProvider, GeminiProvider
from app.web import serve_frontend

VERSION = "0.2.0"


def create_app(settings: Settings, provider: AIProvider | None) -> FastAPI:
    # The interactive docs load scripts from a CDN, so they are for development only.
    docs = {} if settings.frontend_dir is None else {"openapi_url": None}
    app = FastAPI(title="BriefReady API", version=VERSION, **docs)
    app.add_middleware(BodySizeLimit)
    install_error_handlers(app)
    gate = AnalysisGate(
        settings.max_concurrent_analyses,
        settings.generations_per_minute,
        settings.generations_per_day,
        settings.client_analyses_per_hour,
        settings.client_analyses_per_day,
    )

    @app.get("/api/health")
    def health() -> HealthResponse:
        """Liveness only: it says nothing about AI provider access."""
        return HealthResponse(status="ok", service="briefready-api", version=VERSION)

    @app.post(
        "/api/analyze",
        responses={422: {"model": ErrorResponse}, "default": {"model": ErrorResponse}},
    )
    async def analyze_request(body: AnalysisRequest, request: Request) -> AnalysisResponse:
        """Analyse a client request. Makes at most two AI calls and stores nothing."""
        async with gate.slot(client_of(request, settings.client_ip_header)) as slot:
            if provider is None:
                raise ServiceError(ErrorCode.PROVIDER_NOT_CONFIGURED)
            return await analyze(body.original_text, MeteredProvider(provider, slot))

    if settings.frontend_dir is not None:
        serve_frontend(app, settings.frontend_dir)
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
