from fastapi import FastAPI

from app.contracts import HealthResponse
from app.errors import install_error_handlers

VERSION = "0.1.0"

app = FastAPI(title="BriefReady API", version=VERSION)
install_error_handlers(app)


@app.get("/api/health")
def health() -> HealthResponse:
    """Liveness only: it says nothing about AI provider access."""
    return HealthResponse(status="ok", service="briefready-api", version=VERSION)
