import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.contracts import MAX_ORIGINAL_TEXT_LENGTH, AnalysisRequest, AnalysisResponse, ErrorCode
from app.errors import ERRORS, install_error_handlers
from app.main import app

client = TestClient(app)


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "briefready-api",
        "version": "0.1.0",
    }


def test_analysis_is_not_exposed_before_it_exists():
    response = client.post("/api/analyses", json={"original_text": "Build a site"})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_method_not_allowed_uses_the_envelope_and_keeps_allow_header():
    response = client.post("/api/health")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"
    assert "GET" in response.headers["allow"]


def test_every_error_code_is_mapped():
    assert set(ERRORS) == set(ErrorCode)


@pytest.fixture
def probe():
    """A test-only app: checks request handling without shipping a fake endpoint."""
    probe_app = FastAPI()
    install_error_handlers(probe_app)

    @probe_app.post("/echo")
    def echo(request: AnalysisRequest) -> dict[str, str]:
        return {"text": request.original_text}

    @probe_app.get("/crash")
    def crash() -> None:
        raise RuntimeError("secret detail")

    @probe_app.post("/invalid-response", response_model=AnalysisResponse)
    def invalid_response(request: AnalysisRequest) -> dict[str, str]:
        return {"original_text": request.original_text}

    return TestClient(probe_app, raise_server_exceptions=False)


def test_text_survives_http_unchanged(probe):
    text = "  \r\n\tCafe\u0301 vs Café 👩‍💻 हिन्दी\u00a0\n\n "
    assert probe.post("/echo", json={"original_text": text}).json() == {"text": text}


@pytest.mark.parametrize(
    ("body", "code"),
    [
        (b'{"original_text": ""}', "INPUT_EMPTY"),
        (b'{"original_text": " \\n\\t "}', "INPUT_EMPTY"),
        (b'{"original_text": "\\u200b\\ufeff\\u0000"}', "INPUT_EMPTY"),  # invisible
        (
            b'{"original_text": "' + b"SENSITIVE" * MAX_ORIGINAL_TEXT_LENGTH + b'"}',
            "INPUT_TOO_LONG",
        ),
        (b"{}", "INVALID_REQUEST"),
        (b"", "INVALID_REQUEST"),
        (b'{"original_text": null}', "INVALID_REQUEST"),
        (b"SENSITIVE not json", "INVALID_REQUEST"),
        (b'{"original_text": "SENSITIVE \xff"}', "INVALID_REQUEST"),  # invalid UTF-8
        (b'{"original_text": "SENSITIVE", "x": 1}', "INVALID_REQUEST"),
        (b'{"original_text": "SENSITIVE \\ud800"}', "INVALID_REQUEST"),  # lone surrogate
    ],
)
def test_invalid_input_has_stable_code_and_is_not_echoed(probe, body, code):
    response = probe.post("/echo", content=body, headers={"content-type": "application/json"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == code
    assert "SENSITIVE" not in response.text


def test_unhandled_error_hides_details(probe):
    response = probe.get("/crash")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "secret" not in response.text


def test_invalid_response_does_not_leak_client_text(probe, caplog):
    # A re-raised exception would be logged by the server with its full contents.
    strict = TestClient(probe.app)
    with caplog.at_level(logging.ERROR):
        response = strict.post("/invalid-response", json={"original_text": "SENSITIVE"})
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "Invalid response" in caplog.text
    assert "SENSITIVE" not in response.text + caplog.text
