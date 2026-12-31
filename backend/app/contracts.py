"""API contracts. The rules here are explained in docs/CONTRACTS.md.

Offsets are Unicode code-point indexes (Python `str` indexes), half-open.
JavaScript must convert them before slicing; see frontend/src/contracts/offsets.ts.

After changing this file, regenerate the schema and the TypeScript types:
    python scripts/export_schema.py   (in backend/)
    npm run contracts:generate        (in frontend/)
"""

import unicodedata
from collections.abc import Iterable
from enum import StrEnum
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from pydantic_core import PydanticCustomError

MAX_ORIGINAL_TEXT_LENGTH = 20_000  # Unicode code points

# Spaces, line breaks, control characters and invisible formatting characters.
_INVISIBLE_CATEGORIES = {"Zs", "Zl", "Zp", "Cc", "Cf"}


def is_blank(value: str) -> bool:
    return all(unicodedata.category(char) in _INVISIBLE_CATEGORIES for char in value)


def _check_text(value: str) -> str:
    # Checks only. The value is never stripped or normalised.
    if any("\ud800" <= char <= "\udfff" for char in value):
        # JSON can smuggle in lone surrogates, which cannot be encoded as UTF-8.
        raise PydanticCustomError("invalid_unicode", "Text must be valid Unicode")
    if is_blank(value):
        raise PydanticCustomError("blank_text", "Text must contain visible characters")
    return value


def _reject_duplicates(values: list) -> list:
    if len(values) != len(set(values)):
        raise ValueError("list entries must be unique")
    return values


NonBlankText = Annotated[str, AfterValidator(_check_text)]
# The length limit must precede the validator to keep the "string_too_long" error type.
OriginalText = Annotated[
    str, Field(max_length=MAX_ORIGINAL_TEXT_LENGTH), AfterValidator(_check_text)
]
RequirementId = Annotated[str, Field(pattern=r"^REQ-[0-9]{3}$")]
RequirementIds = Annotated[
    list[RequirementId], Field(min_length=1), AfterValidator(_reject_duplicates)
]


class Contract(BaseModel):
    # Input values are hidden in errors so client text does not leak into logs.
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)


# --- Health ---------------------------------------------------------------


class HealthResponse(Contract):
    status: Literal["ok"]
    service: Literal["briefready-api"]
    version: str


# --- Request --------------------------------------------------------------


class AnalysisRequest(Contract):
    original_text: OriginalText


# --- Requirements ---------------------------------------------------------


class Category(StrEnum):
    OBJECTIVE = "objective"  # why the client wants the project
    CONTEXT = "context"  # background facts, not work to be done
    FUNCTIONAL = "functional"
    DESIGN = "design"
    CONTENT = "content"
    TECHNICAL = "technical"
    TIMELINE = "timeline"
    BUDGET = "budget"
    LEGAL = "legal"
    SUPPORT = "support"
    OTHER = "other"


# Confirmed records in these categories inform the project but are not deliverables.
NON_DELIVERABLE_CATEGORIES = frozenset(
    {Category.OBJECTIVE, Category.CONTEXT, Category.TIMELINE, Category.BUDGET}
)


class Modality(StrEnum):
    REQUIRED = "required"
    EXCLUDED = "excluded"
    CONDITIONAL = "conditional"
    OPTIONAL = "optional"
    UNDETERMINED = "undetermined"


class Evidence(Contract):
    """An exact quote. The server, never the AI model, computes the offsets."""

    quote: NonBlankText
    start: Annotated[int, Field(ge=0, description="Inclusive code-point offset")]
    end: Annotated[int, Field(gt=0, description="Exclusive code-point offset")]

    @model_validator(mode="after")
    def _length_matches(self) -> Self:
        if self.end - self.start != len(self.quote):
            raise ValueError("end - start must equal the quote length in code points")
        return self


class _RequirementBase(Contract):
    id: RequirementId
    category: Category
    claim: Annotated[
        NonBlankText,
        Field(description="One atomic statement, including any negation it carries"),
    ]
    reason: Annotated[NonBlankText, Field(description="Why the record has this status")]


class _EvidencedRequirement(_RequirementBase):
    evidence: Annotated[
        list[Evidence], Field(min_length=1), AfterValidator(_reject_duplicates)
    ]
    condition: Annotated[
        NonBlankText | None,
        Field(description="Set if and only if modality is 'conditional'"),
    ]

    @model_validator(mode="after")
    def _condition_matches_modality(self) -> Self:
        if (self.modality == Modality.CONDITIONAL) != (self.condition is not None):
            raise ValueError("condition must be set if and only if modality is 'conditional'")
        return self


class ConfirmedRequirement(_EvidencedRequirement):
    """The quotes are verified. The interpretation passed an AI review, which can be wrong."""

    status: Literal["confirmed"]
    modality: Literal[
        Modality.REQUIRED, Modality.EXCLUDED, Modality.CONDITIONAL, Modality.OPTIONAL
    ]


class UnclearRequirement(_EvidencedRequirement):
    status: Literal["unclear"]
    modality: Modality


class MissingRequirement(_RequirementBase):
    """A decision the client never addressed. It has no evidence field to fabricate."""

    status: Literal["missing"]
    modality: Literal[Modality.UNDETERMINED]


Requirement = Annotated[
    ConfirmedRequirement | UnclearRequirement | MissingRequirement,
    Field(discriminator="status"),
]


# --- Questions, brief, checklist ------------------------------------------


class Priority(StrEnum):
    P1 = "P1"  # blocks scope or feasibility
    P2 = "P2"  # affects implementation or acceptance
    P3 = "P3"  # preference or refinement


class ClarificationQuestion(Contract):
    id: Annotated[str, Field(pattern=r"^Q-[0-9]{3}$")]
    priority: Priority
    question: NonBlankText
    requirement_ids: Annotated[
        RequirementIds, Field(description="Unclear or missing records only")
    ]


class BriefStatement(Contract):
    text: NonBlankText
    requirement_ids: RequirementIds


class ProjectBrief(Contract):
    """Every requirement record appears exactly once, in the section brief_section() names."""

    objective: list[BriefStatement]
    confirmed_requirements: list[BriefStatement]
    exclusions: list[BriefStatement]
    conditional: list[BriefStatement]
    optional: list[BriefStatement]
    open_decisions: Annotated[
        list[BriefStatement], Field(description="Unclear and missing records")
    ]


def brief_section(record: Requirement) -> str:
    if record.status != "confirmed":
        return "open_decisions"
    if record.modality == Modality.EXCLUDED:
        return "exclusions"
    if record.modality in (Modality.CONDITIONAL, Modality.OPTIONAL):
        return record.modality.value
    if record.category == Category.OBJECTIVE:
        return "objective"
    return "confirmed_requirements"


def is_deliverable(record: Requirement) -> bool:
    return (
        record.status == "confirmed"
        and record.modality != Modality.EXCLUDED
        and record.category not in NON_DELIVERABLE_CATEGORIES
    )


class ChecklistItem(Contract):
    id: Annotated[str, Field(pattern=r"^DEL-[0-9]{3}$")]
    text: NonBlankText
    modality: Annotated[
        Literal[Modality.REQUIRED, Modality.CONDITIONAL, Modality.OPTIONAL],
        Field(description="Must equal the modality of every referenced record"),
    ]
    requirement_ids: Annotated[
        RequirementIds, Field(description="Confirmed, non-excluded records only")
    ]


class DeliverablesChecklist(Contract):
    """Covers every record for which is_deliverable() is true."""

    items: list[ChecklistItem]


# --- Analysis response ----------------------------------------------------


class AnalysisStage(StrEnum):
    EXTRACTION = "extraction"
    REVIEW = "review"
    VALIDATION = "validation"


class IssueCode(StrEnum):
    STAGE_FAILED = "stage_failed"
    CANDIDATE_REJECTED = "candidate_rejected"
    CLAIM_REJECTED = "claim_rejected"
    NOT_REVIEWED = "not_reviewed"
    OUTPUT_TRUNCATED = "output_truncated"
    EVIDENCE_REJECTED = "evidence_rejected"
    REFERENCE_REJECTED = "reference_rejected"


class AnalysisIssue(Contract):
    stage: AnalysisStage
    code: IssueCode
    message: NonBlankText


class AnalysisResponse(Contract):
    """A usable result. If nothing usable was produced, return ErrorResponse instead."""

    original_text: OriginalText
    state: Annotated[
        Literal["complete", "partial"],
        Field(
            description="'complete' means every step ran and no issue was recorded. It does "
            "not mean that every requirement in the original text was found."
        ),
    ]
    issues: Annotated[
        list[AnalysisIssue], Field(description="Empty if and only if state is 'complete'")
    ]
    requirements: Annotated[list[Requirement], Field(min_length=1)]
    questions: list[ClarificationQuestion]
    brief: Annotated[ProjectBrief | None, Field(description="Null only when partial")]
    checklist: Annotated[
        DeliverablesChecklist | None, Field(description="Null only when partial")
    ]

    @model_validator(mode="after")
    def _state_is_honest(self) -> Self:
        if (self.state == "complete") != (not self.issues):
            raise ValueError("state must be 'complete' if and only if there are no issues")
        if self.state == "complete" and (self.brief is None or self.checklist is None):
            raise ValueError("a complete analysis must include a brief and a checklist")
        return self

    @model_validator(mode="after")
    def _evidence_matches_original_text(self) -> Self:
        for record in self.requirements:
            if isinstance(record, MissingRequirement):
                continue
            for item in record.evidence:
                if self.original_text[item.start : item.end] != item.quote:
                    raise ValueError(f"{record.id}: evidence does not match original_text")
        return self

    @model_validator(mode="after")
    def _references_are_valid(self) -> Self:
        checklist_items = self.checklist.items if self.checklist else []
        _require_unique("requirement", (r.id for r in self.requirements))
        _require_unique("question", (q.id for q in self.questions))
        _require_unique("checklist item", (i.id for i in checklist_items))

        by_id = {r.id: r for r in self.requirements}
        confirmed = {r.id for r in self.requirements if r.status == "confirmed"}
        unresolved = {r.id for r in self.requirements if r.status != "confirmed"}

        for question in self.questions:
            _require_subset(question.id, question.requirement_ids, unresolved)
        for item in checklist_items:
            _require_subset(item.id, item.requirement_ids, confirmed)
            if any(by_id[id_].modality != item.modality for id_ in item.requirement_ids):
                raise ValueError(f"{item.id}: modality differs from a referenced record")
        return self

    @model_validator(mode="after")
    def _nothing_is_omitted(self) -> Self:
        if self.brief is not None:
            for section in ProjectBrief.model_fields:
                listed = [
                    id_
                    for statement in getattr(self.brief, section)
                    for id_ in statement.requirement_ids
                ]
                expected = [r.id for r in self.requirements if brief_section(r) == section]
                if sorted(listed) != sorted(expected):
                    raise ValueError(f"brief section '{section}' does not match the records")
        if self.checklist is not None:
            covered = {id_ for item in self.checklist.items for id_ in item.requirement_ids}
            if covered != {r.id for r in self.requirements if is_deliverable(r)}:
                raise ValueError("checklist does not match the deliverable records")
        return self


def _require_unique(kind: str, ids: Iterable[str]) -> None:
    ids = list(ids)
    if len(ids) != len(set(ids)):
        raise ValueError(f"{kind} ids must be unique")


def _require_subset(owner: str, ids: list[str], allowed: set[str]) -> None:
    invalid = sorted(set(ids) - allowed)
    if invalid:
        raise ValueError(f"{owner} references unknown or ineligible records: {invalid}")


# --- Errors ---------------------------------------------------------------


class ErrorCode(StrEnum):
    """Stable codes: clients branch on these, never on the message."""

    INPUT_EMPTY = "INPUT_EMPTY"
    INPUT_TOO_LONG = "INPUT_TOO_LONG"
    REQUEST_TOO_LARGE = "REQUEST_TOO_LARGE"
    INVALID_REQUEST = "INVALID_REQUEST"
    NO_REQUIREMENTS_FOUND = "NO_REQUIREMENTS_FOUND"
    RATE_LIMITED = "RATE_LIMITED"
    SERVER_BUSY = "SERVER_BUSY"
    NOT_FOUND = "NOT_FOUND"
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"
    PROVIDER_NOT_CONFIGURED = "PROVIDER_NOT_CONFIGURED"
    PROVIDER_RATE_LIMITED = "PROVIDER_RATE_LIMITED"
    PROVIDER_TIMEOUT = "PROVIDER_TIMEOUT"
    PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
    PROVIDER_REFUSED = "PROVIDER_REFUSED"
    PROVIDER_INVALID_OUTPUT = "PROVIDER_INVALID_OUTPUT"
    INTERNAL_ERROR = "INTERNAL_ERROR"


class ErrorDetail(Contract):
    code: ErrorCode
    message: str
    retryable: bool


class ErrorResponse(Contract):
    error: ErrorDetail
