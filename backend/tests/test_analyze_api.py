import asyncio
import json
import logging

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.contracts import MAX_ORIGINAL_TEXT_LENGTH, ErrorCode
from app.errors import ServiceError
from app.limits import MAX_BODY_BYTES, AnalysisGate
from app.main import _provider_from, create_app
from tests.helpers import FakeProvider, candidate, decision, extraction, review

URL = "/api/analyze"


def app_with(provider, **limits):
    return create_app(Settings(_env_file=None, **limits), provider)


def good_provider() -> FakeProvider:
    return FakeProvider(extraction(candidate("a shop")), review(decision("REQ-001")))


def test_analysis_over_http():
    text = "  We need a shop 👋\r\n"
    provider = good_provider()
    response = TestClient(app_with(provider)).post(URL, json={"original_text": text})
    assert response.status_code == 200
    body = response.json()
    assert body["original_text"] == text
    assert body["state"] == "complete"
    assert body["requirements"][0]["evidence"] == [{"quote": "a shop", "start": 10, "end": 16}]
    assert len(provider.calls) == 2


def test_missing_key_is_reported():
    response = TestClient(app_with(None)).post(URL, json={"original_text": "A shop"})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "PROVIDER_NOT_CONFIGURED"


@pytest.mark.parametrize("key", ["", "  ", None])
def test_blank_key_counts_as_missing(key):
    assert _provider_from(Settings(_env_file=None, gemini_api_key=key)) is None


@pytest.mark.parametrize(
    ("code", "status", "retryable"),
    [
        (ErrorCode.PROVIDER_TIMEOUT, 504, True),
        (ErrorCode.PROVIDER_RATE_LIMITED, 503, True),
        (ErrorCode.PROVIDER_INVALID_OUTPUT, 502, True),
    ],
)
def test_extraction_failure_is_an_error(code, status, retryable):
    provider = FakeProvider(ServiceError(code))
    response = TestClient(app_with(provider)).post(URL, json={"original_text": "A shop"})
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert response.json()["error"]["retryable"] is retryable


def test_invalid_input_never_reaches_the_provider():
    provider = FakeProvider()
    client = TestClient(app_with(provider))
    for text in ("", " \n", "a" * (MAX_ORIGINAL_TEXT_LENGTH + 1)):
        assert client.post(URL, json={"original_text": text}).status_code == 422
    assert provider.calls == []


def test_longest_valid_text_fits_the_byte_limit_even_when_escaped():
    text = "a shop" + "👋" * (MAX_ORIGINAL_TEXT_LENGTH - 6)
    body = json.dumps({"original_text": text})  # ASCII-escaped: 12 bytes per emoji
    response = TestClient(app_with(good_provider())).post(
        URL, content=body, headers={"content-type": "application/json"}
    )
    assert response.status_code == 200


def test_oversized_body_is_refused_with_and_without_content_length():
    client = TestClient(app_with(FakeProvider()))
    chunks = [b"SENSITIVE" * 1000] * (MAX_BODY_BYTES // 9000 + 1)
    for content in (b"".join(chunks), iter(chunks)):
        response = client.post(URL, content=content)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"
        assert "SENSITIVE" not in response.text


def test_rate_limit_applies_to_requests():
    client = TestClient(app_with(good_provider(), analyses_per_minute=1))
    body = {"original_text": "a shop"}
    assert client.post(URL, json=body).status_code == 200
    response = client.post(URL, json=body)
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    assert 1 <= int(response.headers["retry-after"]) <= 60


def test_rate_windows_reopen():
    now = 0.0
    gate = AnalysisGate(max_concurrent=1, per_minute=1, per_day=2, clock=lambda: now)

    async def attempt() -> ErrorCode | None:
        try:
            async with gate.slot():
                return None
        except ServiceError as exc:
            return exc.code

    assert asyncio.run(attempt()) is None
    assert asyncio.run(attempt()) == ErrorCode.RATE_LIMITED
    now = 60.0
    assert asyncio.run(attempt()) is None
    now = 120.0
    assert asyncio.run(attempt()) == ErrorCode.RATE_LIMITED  # daily limit
    now = 86_400.0
    assert asyncio.run(attempt()) is None


def test_concurrency_is_bounded_and_slots_are_released():
    class SlowProvider(FakeProvider):
        async def generate_json(self, **kwargs) -> str:
            started.set()
            await release.wait()
            return await super().generate_json(**kwargs)

    started, release = asyncio.Event(), asyncio.Event()

    async def main():
        provider = SlowProvider(
            extraction(candidate("a shop")),
            review(decision("REQ-001")),
        )
        transport = httpx2.ASGITransport(app=app_with(provider, max_concurrent_analyses=1))
        async with httpx2.AsyncClient(transport=transport, base_url="http://test") as client:
            body = {"original_text": "a shop"}
            first = asyncio.create_task(client.post(URL, json=body))
            await started.wait()
            second = await client.post(URL, json=body)
            release.set()
            provider.outputs += [ServiceError(ErrorCode.PROVIDER_TIMEOUT)]
            assert (await first).status_code == 200
            provider.calls.clear()
            third = await client.post(URL, json=body)
        return second, third

    second, third = asyncio.run(main())
    assert second.status_code == 503
    assert second.json()["error"]["code"] == "SERVER_BUSY"
    assert third.json()["error"]["code"] == "PROVIDER_TIMEOUT"  # It got a slot.


def test_logs_contain_no_client_text_or_model_output(caplog):
    provider = FakeProvider(
        extraction(
            candidate("SENSITIVE shop", claim="SENSITIVE claim"),
            candidate("SENSITIVE invention"),
            {"status": "SENSITIVE"},
        ),
        "SENSITIVE not json",
    )
    with caplog.at_level(logging.DEBUG):
        response = TestClient(app_with(provider)).post(
            URL, json={"original_text": "A SENSITIVE shop"}
        )
    assert response.json()["state"] == "partial"
    assert "Analysis finished" in caplog.text
    assert "SENSITIVE" not in caplog.text
    assert all("SENSITIVE" not in issue["message"] for issue in response.json()["issues"])


def test_api_key_is_masked():
    settings = Settings(_env_file=None, gemini_api_key="SECRET-KEY")
    assert "SECRET-KEY" not in repr(settings) + settings.model_dump_json()
