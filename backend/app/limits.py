"""Protection for the server and the provider quota. State is in memory, per process."""

import asyncio
import ipaddress
import logging
import math
import time
from collections import deque
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.contracts import ErrorCode
from app.errors import ServiceError, error_response
from app.provider import AIProvider

logger = logging.getLogger("uvicorn.error")

# 20,000 code points take at most 240,000 bytes, as escaped JSON surrogate pairs.
MAX_BODY_BYTES = 256 * 1024
BODY_TIMEOUT_SECONDS = 20
GENERATIONS_PER_ANALYSIS = 2


class BodySizeLimit:
    """Rejects large or slow bodies before parsing, even without Content-Length."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        too_large = error_response(ErrorCode.REQUEST_TOO_LARGE)
        declared = dict(scope["headers"]).get(b"content-length", b"0")
        if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            return await too_large(scope, receive, send)

        body = bytearray()
        more = True
        deadline = asyncio.get_running_loop().time() + BODY_TIMEOUT_SECONDS
        while more:
            try:
                async with asyncio.timeout_at(deadline):
                    message = await receive()
            except TimeoutError:
                too_slow = error_response(ErrorCode.INVALID_REQUEST, {"Connection": "close"})
                return await too_slow(scope, receive, send)
            if message["type"] != "http.request":
                return None  # The client disconnected.
            body += message.get("body", b"")
            if len(body) > MAX_BODY_BYTES:
                return await too_large(scope, receive, send)
            more = message.get("more_body", False)

        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        return await self.app(scope, replay, send)


def client_of(request: Request, trusted_header: str | None) -> str:
    """Identifies a visitor for rate limiting. Kept in memory only and never logged.

    X-Forwarded-For is never read, because clients can write to it. `trusted_header` must be
    one that the host's proxy always overwrites. If it is missing or unusable, visitors share
    the proxy's own address, which makes the limit stricter rather than absent.
    """
    candidates = request.headers.getlist(trusted_header) if trusted_header else []
    peer = request.client.host if request.client else ""
    try:
        address = ipaddress.ip_address(candidates[0] if len(candidates) == 1 else peer)
    except ValueError:
        return peer
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        # One visitor usually controls a whole /64 network.
        return str(ipaddress.ip_network((int(address), 64), strict=False))
    return str(address)


class AnalysisGate:
    """Limits concurrent analyses, AI generation attempts, and analyses per visitor.

    Refuses at once instead of queueing. An analysis starts only if both of its possible
    attempts fit every budget, so a budget cannot be exceeded or run out halfway.
    """

    def __init__(
        self,
        max_concurrent: int,
        generations_per_minute: int,
        generations_per_day: int,
        client_per_hour: int,
        client_per_day: int,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_concurrent = max_concurrent
        self._budgets: list[tuple[int, int, deque[float]]] = [
            (60, generations_per_minute, deque()),
            (86_400, generations_per_day, deque()),
        ]
        self._client_limits = [(3600, client_per_hour), (86_400, client_per_day)]
        self._visits: deque[tuple[float, str]] = deque(maxlen=10_000)
        self._clock = clock
        self._active = 0
        self._reserved = 0

    @asynccontextmanager
    async def slot(self, client: str) -> AsyncIterator["_Slot"]:
        # No await before the counters change, so concurrent requests cannot interleave.
        now = self._clock()
        if self._active >= self._max_concurrent:
            raise _refusal("concurrency", ErrorCode.SERVER_BUSY, 10)
        self._check_client(client, now)
        self._check_budgets(now)
        self._visits.append((now, client))
        self._active += 1
        self._reserved += GENERATIONS_PER_ANALYSIS
        slot = _Slot(self)
        try:
            yield slot
        finally:
            self._active -= 1
            self._reserved -= slot.unused

    def _check_client(self, client: str, now: float) -> None:
        visits = [at for at, who in self._visits if who == client]
        for seconds, limit in self._client_limits:
            recent = [at for at in visits if at > now - seconds]
            if len(recent) >= limit:
                raise _refusal("visitor", ErrorCode.RATE_LIMITED, recent[-limit] + seconds - now)

    def _check_budgets(self, now: float) -> None:
        for seconds, limit, attempts in self._budgets:
            while attempts and attempts[0] <= now - seconds:
                attempts.popleft()
            excess = len(attempts) + self._reserved + GENERATIONS_PER_ANALYSIS - limit
            if excess > 0:
                # Attempts that are still reserved have no time yet, so assume a full window.
                freed_at = attempts[excess - 1] if excess <= len(attempts) else now
                wait = freed_at + seconds - now
                raise _refusal(f"{seconds} s budget", ErrorCode.RATE_LIMITED, wait)

    def _count_attempt(self) -> None:
        self._reserved -= 1
        now = self._clock()
        for _, _, attempts in self._budgets:
            attempts.append(now)


class _Slot:
    """One analysis's permission to make its generation attempts."""

    def __init__(self, gate: AnalysisGate) -> None:
        self._gate = gate
        self.unused = GENERATIONS_PER_ANALYSIS

    def spend(self) -> None:
        if self.unused == 0:
            raise RuntimeError("An analysis tried to exceed its generation attempts")
        self.unused -= 1
        self._gate._count_attempt()


class MeteredProvider:
    """Counts each attempt before it is made, so failed attempts count too."""

    def __init__(self, provider: AIProvider, slot: _Slot) -> None:
        self._provider = provider
        self._slot = slot

    async def generate_json(self, *, system: str, prompt: str, schema: dict[str, Any]) -> str:
        self._slot.spend()
        return await self._provider.generate_json(system=system, prompt=prompt, schema=schema)


def _refusal(limit: str, code: ErrorCode, wait: float) -> ServiceError:
    logger.info("Analysis refused by the %s limit", limit)
    return ServiceError(code, retry_after=max(math.ceil(wait), 1))
