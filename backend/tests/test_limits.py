import asyncio

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from app.config import Settings
from app.contracts import ErrorCode
from app.errors import ServiceError
from app.limits import AnalysisGate, BodySizeLimit, client_of
from app.main import create_app
from tests.helpers import FakeProvider, candidate, decision, extraction, review

URL = "/api/analyze"
BODY = {"original_text": "a shop"}


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


def gate(clock, concurrent=2, minute=10, day=1000, client_hour=1000, client_day=1000):
    return AnalysisGate(concurrent, minute, day, client_hour, client_day, clock=clock)


async def attempt(gate, client="1.1.1.1", generations=2) -> int | None:
    """Runs one analysis. Returns None, or the seconds to wait if it was refused."""
    try:
        async with gate.slot(client) as slot:
            for _ in range(generations):
                slot.spend()
    except ServiceError as exc:
        assert exc.code == ErrorCode.RATE_LIMITED
        return exc.retry_after
    return None


def test_no_rolling_minute_exceeds_the_budget_even_with_late_second_calls():
    # Counting analyses instead of attempts allowed 12 attempts here.
    async def main() -> list[float]:
        clock = Clock()
        g = gate(clock)
        made = []
        slow = [g.slot("a"), g.slot("b")]
        slots = [await s.__aenter__() for s in slow]
        for at in (0.0, 45.0):
            clock.now = at
            for slot in slots:
                slot.spend()
                made.append(at)
        for s in slow:
            await s.__aexit__(None, None, None)
        for step in range(600, 1200):
            clock.now = step / 10
            if await attempt(g) is None:
                made += [clock.now] * 2
        return made

    made = asyncio.run(main())
    busiest = max(sum(start <= t < start + 60 for t in made) for start in made)
    assert busiest == 10


def test_unused_attempts_are_returned_and_failed_ones_are_not():
    async def main():
        g = gate(Clock(), day=4)
        assert await attempt(g, generations=0) is None
        assert await attempt(g, generations=1) is None
        assert await attempt(g, generations=1) is None
        assert await attempt(g, generations=1) is None
        assert await attempt(g) == 86_400  # One attempt is left, but two are needed.

    asyncio.run(main())


def test_reserved_attempts_block_others_before_they_are_made():
    async def main():
        g = gate(Clock(), minute=3)
        async with g.slot("a"):
            assert await attempt(g, "b") == 60

    asyncio.run(main())


def test_budgets_reopen_as_attempts_expire():
    async def main():
        clock = Clock()
        g = gate(clock, minute=2, day=4)
        assert await attempt(g) is None
        clock.now = 10
        assert await attempt(g) == 50
        clock.now = 60
        assert await attempt(g) is None
        clock.now = 120
        assert await attempt(g) == 86_400 - 120
        clock.now = 86_400
        assert await attempt(g) is None

    asyncio.run(main())


def test_each_visitor_has_their_own_limits():
    async def main():
        clock = Clock()
        g = gate(clock, client_hour=2, client_day=3)
        assert await attempt(g, "a") is None
        clock.now = 100
        assert await attempt(g, "a") is None
        assert await attempt(g, "a") == 3500
        assert await attempt(g, "b") is None
        clock.now = 3600
        assert await attempt(g, "a") is None
        clock.now = 7200
        assert await attempt(g, "a") == 86_400 - 7200

    asyncio.run(main())


def test_a_third_generation_is_impossible():
    async def main():
        async with gate(Clock()).slot("a") as slot:
            slot.spend()
            slot.spend()
            with pytest.raises(RuntimeError):
                slot.spend()

    asyncio.run(main())


def test_failed_provider_calls_use_the_budget():
    failures = [ServiceError(ErrorCode.PROVIDER_UNAVAILABLE)] * 2
    settings = Settings(_env_file=None, generations_per_day=3)
    client = TestClient(create_app(settings, FakeProvider(*failures)))
    codes = [client.post(URL, json=BODY).json()["error"]["code"] for _ in range(3)]
    assert codes == ["PROVIDER_UNAVAILABLE", "PROVIDER_UNAVAILABLE", "RATE_LIMITED"]


def test_refused_and_invalid_requests_use_no_visitor_allowance():
    provider = FakeProvider(extraction(candidate("a shop")), review(decision("REQ-001")))
    settings = Settings(_env_file=None, client_analyses_per_hour=1)
    client = TestClient(create_app(settings, provider))
    assert client.post(URL, json={"original_text": " "}).status_code == 422
    assert client.post(URL, json=BODY).status_code == 200
    assert client.post(URL, json=BODY).status_code == 429


def request(peer="10.0.0.1", *headers: tuple[str, str]) -> Request:
    raw = [(k.encode(), v.encode()) for k, v in headers]
    return Request({"type": "http", "client": (peer, 1), "headers": raw})


def test_forwarding_headers_are_ignored_unless_configured():
    spoofed = request("10.0.0.1", ("x-forwarded-for", "9.9.9.9"), ("cf-connecting-ip", "8.8.8.8"))
    assert client_of(spoofed, None) == "10.0.0.1"
    assert client_of(spoofed, "cf-connecting-ip") == "8.8.8.8"


@pytest.mark.parametrize(
    "headers",
    [
        [],
        [("cf-connecting-ip", "not an address")],
        [("cf-connecting-ip", "")],
        [("cf-connecting-ip", "8.8.8.8, 9.9.9.9")],
        [("cf-connecting-ip", "8.8.8.8"), ("cf-connecting-ip", "9.9.9.9")],
        [("x-forwarded-for", "9.9.9.9")],
    ],
)
def test_unusable_header_falls_back_to_the_shared_peer(headers):
    assert client_of(request("10.0.0.1", *headers), "cf-connecting-ip") == "10.0.0.1"


def test_ipv6_visitors_are_grouped_by_network():
    a, b, c = (
        client_of(request("::1", ("cf-connecting-ip", ip)), "cf-connecting-ip")
        for ip in ("2001:db8::1", "2001:db8::ffff:2", "2001:db8:0:1::1")
    )
    assert a == b != c
    assert client_of(request("::ffff:1.2.3.4"), None) == "1.2.3.4"


def test_untrustworthy_header_cannot_be_configured():
    with pytest.raises(ValueError):
        Settings(_env_file=None, client_ip_header="x-forwarded-for")


def test_slow_body_is_refused(monkeypatch):
    monkeypatch.setattr("app.limits.BODY_TIMEOUT_SECONDS", 0.05)
    sent = []

    async def main():
        async def never(*_):
            await asyncio.sleep(30)

        async def send(message):
            sent.append(message)

        await BodySizeLimit(never)({"type": "http", "headers": []}, never, send)

    asyncio.run(asyncio.wait_for(main(), 5))
    assert sent[0]["status"] == 422
