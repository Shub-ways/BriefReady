"""Runs the real Gemini SDK against a fake HTTP transport. No network access."""

import asyncio
import json

import httpx2
import pytest

from app.contracts import ErrorCode
from app.errors import ServiceError
from app.provider import GeminiProvider

KEY = "SECRET-KEY"


def call(respond, timeout: float = 30) -> tuple[str | ErrorCode, list[httpx2.Request]]:
    requests = []

    async def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return await respond(request)

    async def main():
        client = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
        provider = GeminiProvider(KEY, "test-model", timeout, http_client=client)
        return await provider.generate_json(system="SYS", prompt="PROMPT", schema={"x": 1})

    try:
        return asyncio.run(main()), requests
    except ServiceError as exc:
        # The original error can quote the request, so it must not be chained.
        assert exc.__context__ is None or exc.__suppress_context__
        return exc.code, requests


def replying(status: int, body: dict | str):
    async def respond(_):
        content = body if isinstance(body, str) else json.dumps(body)
        return httpx2.Response(
            status, content=content, headers={"content-type": "application/json"}
        )

    return respond


def output(text: str = '{"ok": 1}', finish: str = "STOP") -> dict:
    return {
        "candidates": [
            {"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": finish}
        ]
    }


def test_success_sends_one_structured_request():
    result, requests = call(replying(200, output()))
    assert result == '{"ok": 1}'
    assert len(requests) == 1
    assert KEY not in str(requests[0].url)
    config = json.loads(requests[0].content)["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert config["responseJsonSchema"] == {"x": 1}


@pytest.mark.parametrize(
    ("status", "body", "code"),
    [
        (429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED"}}, "PROVIDER_RATE_LIMITED"),
        (500, {"error": {"code": 500}}, "PROVIDER_UNAVAILABLE"),
        (503, {"error": {"code": 503}}, "PROVIDER_UNAVAILABLE"),
        (504, {"error": {"code": 504}}, "PROVIDER_TIMEOUT"),
        (403, {"error": {"code": 403}}, "PROVIDER_NOT_CONFIGURED"),
        (404, {"error": {"code": 404}}, "PROVIDER_NOT_CONFIGURED"),
        (
            400,
            {"error": {"code": 400, "details": [{"reason": "API_KEY_INVALID"}]}},
            "PROVIDER_NOT_CONFIGURED",
        ),
        (400, {"error": {"code": 400}}, "PROVIDER_REFUSED"),
        (200, {"promptFeedback": {"blockReason": "SAFETY"}}, "PROVIDER_REFUSED"),
        (200, output(finish="SAFETY"), "PROVIDER_REFUSED"),
        (200, output(finish="MAX_TOKENS"), "PROVIDER_INVALID_OUTPUT"),
        (200, output(text=""), "PROVIDER_INVALID_OUTPUT"),
        (200, "<html>", "PROVIDER_INVALID_OUTPUT"),
    ],
)
def test_failures_map_to_stable_codes_without_retrying(status, body, code):
    result, requests = call(replying(status, body))
    assert result == code
    assert len(requests) == 1


@pytest.mark.parametrize(
    "error", [httpx2.ConnectError("SENSITIVE"), httpx2.StreamClosed(), KeyError("SENSITIVE")]
)
def test_any_transport_failure_is_sanitised_and_not_retried(error, caplog):
    async def respond(_):
        raise error

    result, requests = call(respond)
    assert result == ErrorCode.PROVIDER_UNAVAILABLE
    assert len(requests) == 1
    assert "SENSITIVE" not in caplog.text


def test_slow_provider_times_out():
    async def respond(_):
        await asyncio.sleep(5)

    result, requests = call(respond, timeout=0.2)
    assert result == ErrorCode.PROVIDER_TIMEOUT
    assert len(requests) == 1
