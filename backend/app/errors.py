"""Maps every failure to the ErrorResponse envelope, without echoing user input."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError, ResponseValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.contracts import MAX_ORIGINAL_TEXT_LENGTH, ErrorCode, ErrorDetail, ErrorResponse

logger = logging.getLogger("uvicorn.error")

# code -> (HTTP status, retryable, message)
ERRORS: dict[ErrorCode, tuple[int, bool, str]] = {
    ErrorCode.INPUT_EMPTY: (422, False, "Enter the client's request before analysing it."),
    ErrorCode.INPUT_TOO_LONG: (
        422,
        False,
        f"The request is longer than {MAX_ORIGINAL_TEXT_LENGTH:,} characters.",
    ),
    ErrorCode.REQUEST_TOO_LARGE: (413, False, "The request body is too large."),
    ErrorCode.INVALID_REQUEST: (422, False, "The request is not valid."),
    ErrorCode.NO_REQUIREMENTS_FOUND: (
        422,
        False,
        "No project requirements were found in this text.",
    ),
    ErrorCode.RATE_LIMITED: (429, True, "Too many analyses were requested. Try again later."),
    ErrorCode.SERVER_BUSY: (503, True, "Other analyses are running. Try again shortly."),
    ErrorCode.NOT_FOUND: (404, False, "This endpoint does not exist."),
    ErrorCode.METHOD_NOT_ALLOWED: (405, False, "This method is not allowed here."),
    ErrorCode.PROVIDER_NOT_CONFIGURED: (
        503,
        False,
        "The AI provider is not configured correctly on the server.",
    ),
    ErrorCode.PROVIDER_RATE_LIMITED: (
        503,
        True,
        "The AI provider's rate limit or quota was reached.",
    ),
    ErrorCode.PROVIDER_TIMEOUT: (504, True, "The AI provider took too long to respond."),
    ErrorCode.PROVIDER_UNAVAILABLE: (502, True, "The AI provider could not be reached."),
    ErrorCode.PROVIDER_REFUSED: (502, False, "The AI provider declined this request."),
    ErrorCode.PROVIDER_INVALID_OUTPUT: (502, True, "The AI provider's output was unusable."),
    ErrorCode.INTERNAL_ERROR: (500, False, "Something went wrong on the server."),
}


class ServiceError(Exception):
    """An expected failure, identified only by its stable code."""

    def __init__(self, code: ErrorCode, retry_after: int | None = None) -> None:
        super().__init__(code.value)
        self.code = code
        self.retry_after = retry_after


def error_response(code: ErrorCode, headers: dict[str, str] | None = None) -> JSONResponse:
    status, retryable, message = ERRORS[code]
    body = ErrorResponse(error=ErrorDetail(code=code, message=message, retryable=retryable))
    return JSONResponse(body.model_dump(mode="json"), status_code=status, headers=headers)


async def _on_service_error(_: Request, exc: ServiceError) -> JSONResponse:
    headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after else None
    return error_response(exc.code, headers)


async def _on_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # FastAPI's default handler would return the submitted text in the response.
    found = {(tuple(e["loc"]), e["type"]) for e in exc.errors()}
    text_field = ("body", "original_text")
    if (text_field, "string_too_long") in found:
        return error_response(ErrorCode.INPUT_TOO_LONG)
    if (text_field, "blank_text") in found:
        return error_response(ErrorCode.INPUT_EMPTY)
    return error_response(ErrorCode.INVALID_REQUEST)


async def _on_http_error(_: Request, exc: HTTPException) -> JSONResponse:
    code = {
        404: ErrorCode.NOT_FOUND,
        405: ErrorCode.METHOD_NOT_ALLOWED,
    }.get(
        exc.status_code,
        ErrorCode.INVALID_REQUEST if exc.status_code < 500 else ErrorCode.INTERNAL_ERROR,
    )
    return error_response(code, headers=exc.headers)


async def _on_response_validation_error(
    _: Request, exc: ResponseValidationError
) -> JSONResponse:
    # Left unhandled, its traceback would write the response, with client text, to the log.
    logger.error("Invalid response: %s", [(e["loc"], e["type"]) for e in exc.errors()])
    return error_response(ErrorCode.INTERNAL_ERROR)


async def _on_unhandled_error(_: Request, __: Exception) -> JSONResponse:
    return error_response(ErrorCode.INTERNAL_ERROR)


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ServiceError, _on_service_error)
    app.add_exception_handler(RequestValidationError, _on_validation_error)
    app.add_exception_handler(ResponseValidationError, _on_response_validation_error)
    app.add_exception_handler(HTTPException, _on_http_error)
    app.add_exception_handler(Exception, _on_unhandled_error)
