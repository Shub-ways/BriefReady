"""What the AI model is asked to return. Untrusted until the pipeline has checked it.

These differ from the API contracts on purpose: they have no IDs or offsets to trust.
"""

from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.contracts import Category, Modality, NonBlankText, Priority

MAX_CANDIDATES = 60

ShortText = Annotated[NonBlankText, Field(max_length=600)]


class _AIModel(BaseModel):
    model_config = ConfigDict(extra="ignore", hide_input_in_errors=True)


class CandidateQuestion(_AIModel):
    priority: Priority
    text: ShortText


class CandidateEvidence(_AIModel):
    quote: str
    context_before: str
    context_after: str


class Candidate(_AIModel):
    status: Literal["confirmed", "unclear", "missing"]
    category: Category
    modality: Modality
    condition: Annotated[str, Field(max_length=600)]
    claim: ShortText
    reason: ShortText
    evidence: Annotated[list[CandidateEvidence], Field(max_length=5)]
    question: CandidateQuestion | None


class Verdict(StrEnum):
    SUPPORTED = "supported"
    UNCLEAR = "unclear"
    UNSUPPORTED = "unsupported"


class Decision(_AIModel):
    id: str
    verdict: Verdict
    modality: Modality
    conflicts_with: list[str]
    reason: ShortText
    question_is_redundant: bool
    question: CandidateQuestion | None


# Items are validated one at a time, so one malformed item does not discard the rest.
class ExtractionOutput(_AIModel):
    candidates: list[Any]


class ReviewOutput(_AIModel):
    decisions: list[Any]


def _list_schema(name: str, item: type[BaseModel]) -> dict[str, Any]:
    schema = item.model_json_schema()
    definitions = schema.pop("$defs", {})
    return {
        "type": "object",
        "properties": {name: {"type": "array", "items": schema}},
        "required": [name],
        "$defs": definitions,
    }


EXTRACTION_SCHEMA = _list_schema("candidates", Candidate)
REVIEW_SCHEMA = _list_schema("decisions", Decision)
