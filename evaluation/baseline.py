"""B0: the strongest reasonable single call.

It gets BriefReady's whole extraction prompt, model, output schema, token limit and timeout,
plus an instruction to check its own work, because it has no second call to do that. What it
lacks is what is being evaluated: the separate review, and quotes and rules checked by code.
"""

from pydantic import ValidationError

from app.ai_schemas import EXTRACTION_SCHEMA, MAX_CANDIDATES, Candidate, ExtractionOutput
from app.contracts import ErrorCode
from app.errors import ServiceError
from app.prompts import EXTRACTION_SYSTEM, extraction_prompt
from app.provider import AIProvider

BASELINE_SYSTEM = (
    EXTRACTION_SYSTEM
    + """

BEFORE YOU ANSWER
Nobody checks your answer after you, so check it yourself and correct it:
- Every quote is in the request, character for character, and fully supports its claim.
- Nothing vague, tentative or contradicted is confirmed. Nothing optional or conditional is
  required. Nothing excluded reads as work to do.
- Every requirement in the request has a record, and none is recorded twice.
- Every missing record is really unanswered, matters for this project and is not excluded.
- No question is generic, repeated or already answered."""
)


async def run_baseline(original_text: str, provider: AIProvider) -> dict:
    """One AI call. Malformed records are dropped one by one, as BriefReady does."""
    output = await provider.generate_json(
        system=BASELINE_SYSTEM,
        prompt=extraction_prompt(original_text),
        schema=EXTRACTION_SCHEMA,
    )
    try:
        raw = ExtractionOutput.model_validate_json(output).candidates
    except ValidationError:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT) from None
    if not raw:
        raise ServiceError(ErrorCode.NO_REQUIREMENTS_FOUND)
    records, malformed = [], 0
    for item in raw[:MAX_CANDIDATES]:
        try:
            records.append(Candidate.model_validate(item).model_dump(mode="json"))
        except ValidationError:
            malformed += 1
    if not records:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT)
    excess = max(0, len(raw) - MAX_CANDIDATES)
    return {
        "state": "partial" if malformed or excess else "complete",
        "malformed": malformed, "excess": excess, "records": records,
    }
