"""The AI provider boundary. Nothing outside this file knows about Gemini."""

import asyncio
import logging
from typing import Any, Protocol

import httpx2
from google import genai
from google.genai import errors, types

from app.contracts import ErrorCode
from app.errors import ServiceError

logger = logging.getLogger("uvicorn.error")
# The SDK's debug messages can contain response text.
logging.getLogger("google_genai").setLevel(logging.WARNING)

MAX_OUTPUT_TOKENS = 16_384

_REFUSALS = {
    types.FinishReason.SAFETY,
    types.FinishReason.RECITATION,
    types.FinishReason.BLOCKLIST,
    types.FinishReason.PROHIBITED_CONTENT,
    types.FinishReason.SPII,
    types.FinishReason.MODEL_ARMOR,
}


class AIProvider(Protocol):
    async def generate_json(self, *, system: str, prompt: str, schema: dict[str, Any]) -> str:
        """Make exactly one generation call. Raise ServiceError on failure."""
        ...


class GeminiProvider:
    def __init__(
        self,
        api_key: str,
        model: str,
        timeout_seconds: float,
        http_client: httpx2.AsyncClient | None = None,
    ) -> None:
        self._model = model
        self._timeout = timeout_seconds
        self._client = genai.Client(
            api_key=api_key,
            vertexai=False,
            http_options=types.HttpOptions(
                timeout=int(timeout_seconds * 1000),
                # 1 means no retries. The SDK treats 0 as "unset" and makes 5 attempts.
                retry_options=types.HttpRetryOptions(attempts=1),
                httpx_async_client=http_client,
            ),
        )

    async def generate_json(self, *, system: str, prompt: str, schema: dict[str, Any]) -> str:
        # Errors are raised "from None" because the originals can quote the request.
        try:
            async with asyncio.timeout(self._timeout):
                response = await self._client.aio.models.generate_content(
                    model=self._model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system,
                        response_mime_type="application/json",
                        response_json_schema=schema,
                        max_output_tokens=MAX_OUTPUT_TOKENS,
                    ),
                )
        except errors.APIError as exc:
            logger.warning("Gemini error: code=%s status=%s", exc.code, exc.status)
            raise ServiceError(_error_code(exc)) from None
        except (TimeoutError, httpx2.TimeoutException):
            raise ServiceError(ErrorCode.PROVIDER_TIMEOUT) from None
        except ValueError:  # A success status with a body the SDK cannot read.
            raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT) from None
        except Exception as exc:  # Log only the type: any message could quote the request.
            logger.warning("Gemini request failed: %s", type(exc).__name__)
            raise ServiceError(ErrorCode.PROVIDER_UNAVAILABLE) from None
        return _read_text(response)


def _error_code(exc: errors.APIError) -> ErrorCode:
    if exc.code == 429:
        return ErrorCode.PROVIDER_RATE_LIMITED
    # An invalid key is reported as 400, and an unknown model as 404.
    if exc.code in (401, 403, 404) or "API_KEY_INVALID" in str(exc.details):
        return ErrorCode.PROVIDER_NOT_CONFIGURED
    if exc.code in (408, 504):
        return ErrorCode.PROVIDER_TIMEOUT
    if exc.code == 400:
        return ErrorCode.PROVIDER_REFUSED
    return ErrorCode.PROVIDER_UNAVAILABLE


def _read_text(response: types.GenerateContentResponse) -> str:
    if not response.candidates:
        raise ServiceError(ErrorCode.PROVIDER_REFUSED)
    candidate = response.candidates[0]
    if candidate.finish_reason in _REFUSALS:
        raise ServiceError(ErrorCode.PROVIDER_REFUSED)
    parts = (candidate.content.parts if candidate.content else None) or []
    text = "".join(part.text or "" for part in parts if not part.thought)
    if candidate.finish_reason != types.FinishReason.STOP or not text:
        logger.warning("Gemini output unusable: finish_reason=%s", candidate.finish_reason)
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT)
    return text
