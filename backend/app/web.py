"""Serves the compiled web app from the API's own origin, for the production image."""

from pathlib import Path

from fastapi import FastAPI
from starlette.datastructures import MutableHeaders
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Message, Receive, Scope, Send

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    # Browsers ignore this over plain HTTP, so local runs are unaffected.
    "Strict-Transport-Security": "max-age=31536000",
}


def serve_frontend(app: FastAPI, directory: Path) -> None:
    """Adds the web app without touching the API's routes, 404s or 405s.

    The app is a single page without client-side routes, so unknown paths are plain 404s.
    """
    files = StaticFiles(directory=directory, html=True)
    api_not_found = app.router.default

    async def fallback(scope: Scope, receive: Receive, send: Send) -> None:
        path = scope["path"]
        is_api = scope["type"] != "http" or path == "/api" or path.startswith("/api/")
        await (api_not_found if is_api else files)(scope, receive, send)

    app.router.default = fallback
    app.add_middleware(ResponseHeaders)


class ResponseHeaders:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update(SECURITY_HEADERS)
                headers["Cache-Control"] = _cache_policy(scope["path"], message["status"])
            await send(message)

        await self.app(scope, receive, send_with_headers)


def _cache_policy(path: str, status: int) -> str:
    if path.startswith("/api/"):
        return "no-store"  # Results contain the client's text.
    if path.startswith("/assets/") and status in (200, 304):
        return "public, max-age=31536000, immutable"  # Their names contain a content hash.
    return "no-cache"
