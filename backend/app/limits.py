"""Protection for the server and the provider quota. State is in memory, per process."""

import math
import time
from collections import deque
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.contracts import ErrorCode
from app.errors import ServiceError, error_response

# 20,000 code points take at most 240,000 bytes, as escaped JSON surrogate pairs.
MAX_BODY_BYTES = 256 * 1024


class BodySizeLimit:
    """Rejects large bodies before anything parses them, even without Content-Length."""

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
        while more:
            message = await receive()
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


class AnalysisGate:
    """Limits concurrent and recent analyses. Refuses at once instead of queueing."""

    def __init__(
        self,
        max_concurrent: int,
        per_minute: int,
        per_day: int,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_concurrent = max_concurrent
        self._windows = [(60, per_minute, deque()), (86_400, per_day, deque())]
        self._clock = clock
        self._active = 0

    @asynccontextmanager
    async def slot(self) -> AsyncIterator[None]:
        # No await before the counters change, so concurrent requests cannot interleave.
        if self._active >= self._max_concurrent:
            raise ServiceError(ErrorCode.SERVER_BUSY, retry_after=10)
        now = self._clock()
        for seconds, limit, starts in self._windows:
            while starts and starts[0] <= now - seconds:
                starts.popleft()
            if len(starts) >= limit:
                wait = math.ceil(starts[0] + seconds - now)
                raise ServiceError(ErrorCode.RATE_LIMITED, retry_after=max(wait, 1))
        for _, _, starts in self._windows:
            starts.append(now)
        self._active += 1
        try:
            yield
        finally:
            self._active -= 1
