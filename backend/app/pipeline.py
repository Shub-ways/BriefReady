"""The analysis pipeline: extract (AI), verify quotes, review (AI), assemble.

At most two AI calls are made, one per stage. Trust only ever goes down: nothing after
extraction can turn a record into a confirmed one. The rules are in docs/ARCHITECTURE.md.
"""

import json
import logging
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from app.ai_schemas import (
    EXTRACTION_SCHEMA,
    MAX_CANDIDATES,
    REVIEW_SCHEMA,
    Candidate,
    CandidateQuestion,
    Decision,
    ExtractionOutput,
    ReviewOutput,
    Verdict,
)
from app.brief import build_brief, build_checklist, build_questions
from app.contracts import (
    AnalysisIssue,
    AnalysisResponse,
    AnalysisStage,
    Category,
    ConfirmedRequirement,
    ErrorCode,
    Evidence,
    IssueCode,
    MissingRequirement,
    Modality,
    Requirement,
    UnclearRequirement,
    is_blank,
)
from app.errors import ServiceError
from app.evidence import EvidenceFailure, locate
from app.prompts import EXTRACTION_SYSTEM, REVIEW_SYSTEM, extraction_prompt, review_prompt
from app.provider import AIProvider

logger = logging.getLogger("uvicorn.error")

_NOT_REVIEWED = "The AI review did not check this, so it is not confirmed."

_ISSUE_MESSAGES = {
    (AnalysisStage.EXTRACTION, IssueCode.OUTPUT_TRUNCATED): (
        f"Extracted items beyond the limit of {MAX_CANDIDATES} were left out: {{n}}."
    ),
    (AnalysisStage.EXTRACTION, IssueCode.CANDIDATE_REJECTED): (
        "Extracted items left out because they were malformed: {n}."
    ),
    (AnalysisStage.VALIDATION, IssueCode.EVIDENCE_REJECTED): (
        "Quotes rejected because they could not be matched to one exact place in the "
        "original text: {n}. Items left without a quote were removed."
    ),
    (AnalysisStage.REVIEW, IssueCode.CLAIM_REJECTED): (
        "Items removed because the AI review found that the text does not support them: {n}."
    ),
    (AnalysisStage.REVIEW, IssueCode.NOT_REVIEWED): (
        "Items the AI review did not check properly: {n}. None of them is confirmed."
    ),
    (AnalysisStage.REVIEW, IssueCode.REFERENCE_REJECTED): (
        "AI review entries ignored because they were malformed or named unknown items: {n}."
    ),
}


@dataclass
class _Draft:
    """A record between extraction and the final contract."""

    id: str
    status: str
    category: Category
    modality: Modality
    condition: str | None
    claim: str
    reason: str
    evidence: list[Evidence]
    question: CandidateQuestion | None

    def make_unclear(self, reason: str) -> None:
        # A missing record stays missing: it was never presented as confirmed.
        if self.status == "confirmed":
            self.status = "unclear"
            self.reason = reason

    def for_review(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "status": self.status,
            "category": self.category,
            "modality": self.modality,
            "condition": self.condition,
            "claim": self.claim,
            "reason": self.reason,
            "quotes": [item.quote for item in self.evidence],
            "question": self.question.text if self.question else None,
        }

    def finish(self) -> Requirement:
        fields = {
            "id": self.id,
            "category": self.category,
            "claim": self.claim,
            "reason": self.reason,
        }
        if self.status == "missing":
            return MissingRequirement(
                **fields, status="missing", modality=Modality.UNDETERMINED
            )
        fields |= {
            "modality": self.modality,
            "condition": self.condition,
            "evidence": self.evidence,
        }
        if self.status == "confirmed":
            return ConfirmedRequirement(**fields, status="confirmed")
        return UnclearRequirement(**fields, status="unclear")


_Issues = Counter[tuple[AnalysisStage, IssueCode]]


async def analyze(original_text: str, provider: AIProvider) -> AnalysisResponse:
    started = time.monotonic()
    issues: _Issues = Counter()

    # AI call 1. A failure here leaves nothing usable, so it propagates as an error.
    output = await provider.generate_json(
        system=EXTRACTION_SYSTEM,
        prompt=extraction_prompt(original_text),
        schema=EXTRACTION_SCHEMA,
    )
    drafts = _verify_candidates(original_text, _parse_extraction(output), issues)
    if not drafts:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT)

    # AI call 2. A failure here is survivable, but then nothing stays confirmed.
    review_failure: ErrorCode | None = None
    try:
        output = await provider.generate_json(
            system=REVIEW_SYSTEM,
            prompt=review_prompt(original_text, [draft.for_review() for draft in drafts]),
            schema=REVIEW_SCHEMA,
        )
        drafts = _apply_review(drafts, _parse_review(output), issues)
    except ServiceError as exc:
        review_failure = exc.code
        for draft in drafts:
            draft.make_unclear(_NOT_REVIEWED)
    if not drafts:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT)

    response = _assemble(original_text, drafts, issues, review_failure)
    # Counts and codes only: never the request, the model output or the records.
    logger.info(
        "Analysis finished: state=%s records=%d issues=%s review_failure=%s ms=%d",
        response.state,
        len(response.requirements),
        [issue.code.value for issue in response.issues],
        review_failure,
        (time.monotonic() - started) * 1000,
    )
    return response


# --- Extraction and evidence ----------------------------------------------


def _parse_extraction(output: str) -> list[Any]:
    try:
        candidates = ExtractionOutput.model_validate_json(output).candidates
    except ValidationError:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT) from None
    if not candidates:
        raise ServiceError(ErrorCode.NO_REQUIREMENTS_FOUND)
    return candidates


def _verify_candidates(
    original_text: str, raw_candidates: list[Any], issues: _Issues
) -> list[_Draft]:
    drafts: list[_Draft] = []
    excess = len(raw_candidates) - MAX_CANDIDATES
    if excess > 0:
        issues[AnalysisStage.EXTRACTION, IssueCode.OUTPUT_TRUNCATED] += excess

    for raw in raw_candidates[:MAX_CANDIDATES]:
        try:
            candidate = Candidate.model_validate(raw)
        except ValidationError:
            issues[AnalysisStage.EXTRACTION, IssueCode.CANDIDATE_REJECTED] += 1
            continue

        evidence: list[Evidence] = []
        if candidate.status != "missing":
            for item in candidate.evidence:
                found = locate(
                    original_text, item.quote, item.context_before, item.context_after
                )
                if isinstance(found, EvidenceFailure):
                    issues[AnalysisStage.VALIDATION, IssueCode.EVIDENCE_REJECTED] += 1
                elif found not in evidence:
                    evidence.append(found)
            if not evidence:
                if not candidate.evidence:
                    issues[AnalysisStage.EXTRACTION, IssueCode.CANDIDATE_REJECTED] += 1
                continue
        drafts.append(
            _draft(original_text, f"REQ-{len(drafts) + 1:03}", candidate, evidence)
        )
    return drafts


def _draft(
    original_text: str, id_: str, candidate: Candidate, evidence: list[Evidence]
) -> _Draft:
    draft = _Draft(
        id=id_,
        status=candidate.status,
        category=candidate.category,
        modality=candidate.modality,
        condition=None if is_blank(candidate.condition) else candidate.condition,
        claim=candidate.claim,
        reason=candidate.reason,
        evidence=evidence,
        question=candidate.question if candidate.status != "confirmed" else None,
    )
    if draft.status == "missing":
        draft.modality, draft.condition = Modality.UNDETERMINED, None
    elif draft.condition and draft.condition.casefold() not in original_text.casefold():
        # The brief presents conditions as the client's own words, so they must be.
        draft.modality, draft.condition = Modality.UNDETERMINED, None
    elif draft.condition is not None:
        # A stated condition always wins, so a qualified item never looks unconditional.
        draft.modality = Modality.CONDITIONAL
    elif draft.modality == Modality.CONDITIONAL:
        draft.modality = Modality.UNDETERMINED
    if draft.modality == Modality.UNDETERMINED:
        draft.make_unclear("The text does not settle whether or when this is wanted.")
    return draft


# --- Review ---------------------------------------------------------------


def _parse_review(output: str) -> list[Any]:
    try:
        return ReviewOutput.model_validate_json(output).decisions
    except ValidationError:
        raise ServiceError(ErrorCode.PROVIDER_INVALID_OUTPUT) from None


def _apply_review(
    drafts: list[_Draft], raw_decisions: list[Any], issues: _Issues
) -> list[_Draft]:
    known = {draft.id for draft in drafts}
    # None marks a malformed decision. It still counts, so that a record with one valid
    # and one malformed decision is not treated as having a clear verdict.
    decisions: dict[str, list[Decision | None]] = defaultdict(list)
    for raw in raw_decisions:
        id_ = raw.get("id") if isinstance(raw, dict) else None
        try:
            decision = Decision.model_validate(raw)
        except ValidationError:
            decision = None
        is_known = isinstance(id_, str) and id_ in known
        if decision is None or not is_known:
            issues[AnalysisStage.REVIEW, IssueCode.REFERENCE_REJECTED] += 1
        if is_known:
            decisions[id_].append(decision)

    # A conflict reported on one side makes both sides unclear.
    conflicts: dict[str, str] = {}
    for id_, found in decisions.items():
        for decision in filter(None, found):
            others = set(decision.conflicts_with) - {id_}
            if others:
                conflicts[id_] = decision.reason
            for other in others & known:
                conflicts.setdefault(other, decision.reason)

    kept = []
    for draft in drafts:
        found = decisions[draft.id]
        if len(found) != 1 or found[0] is None:  # There is no single clear verdict.
            issues[AnalysisStage.REVIEW, IssueCode.NOT_REVIEWED] += 1
            draft.make_unclear(_NOT_REVIEWED)
            kept.append(draft)
            continue
        decision = found[0]
        if decision.verdict == Verdict.UNSUPPORTED:
            # Dropping an unnecessary "missing" record removes nothing the client said.
            if draft.status != "missing":
                issues[AnalysisStage.REVIEW, IssueCode.CLAIM_REJECTED] += 1
            continue
        if draft.id in conflicts:
            draft.make_unclear(conflicts[draft.id])
        elif decision.verdict == Verdict.UNCLEAR:
            draft.make_unclear(decision.reason)
        elif draft.status == "confirmed" and decision.modality != draft.modality:
            _apply_modality(draft, decision)
        _choose_question(draft, decision)
        kept.append(draft)
    return kept


def _apply_modality(draft: _Draft, decision: Decision) -> None:
    # The only correction accepted outright is the one that lowers the commitment.
    if (draft.modality, decision.modality) == (Modality.REQUIRED, Modality.OPTIONAL):
        draft.modality = Modality.OPTIONAL
        draft.reason = decision.reason
    else:
        draft.modality, draft.condition = Modality.UNDETERMINED, None
        draft.make_unclear(decision.reason)


def _choose_question(draft: _Draft, decision: Decision) -> None:
    if decision.question_is_redundant:
        draft.question = None
    if draft.question is None:
        draft.question = decision.question


# --- Assembly -------------------------------------------------------------


def _assemble(
    original_text: str,
    drafts: list[_Draft],
    issues: _Issues,
    review_failure: ErrorCode | None,
) -> AnalysisResponse:
    records = [draft.finish() for draft in drafts]
    reported = [
        AnalysisIssue(stage=stage, code=code, message=_ISSUE_MESSAGES[stage, code].format(n=n))
        for (stage, code), n in issues.items()
    ]
    if review_failure is not None:
        reported.append(
            AnalysisIssue(
                stage=AnalysisStage.REVIEW,
                code=IssueCode.STAGE_FAILED,
                message=(
                    f"The AI review failed ({review_failure.value}), so nothing is confirmed "
                    "and no brief or checklist was made."
                ),
            )
        )
    return AnalysisResponse(
        original_text=original_text,
        state="partial" if reported else "complete",
        issues=reported,
        requirements=records,
        questions=build_questions(
            [
                (draft.id, draft.question.priority, draft.question.text)
                for draft in drafts
                if draft.question and draft.status != "confirmed"
            ]
        ),
        brief=None if review_failure else build_brief(records),
        checklist=None if review_failure else build_checklist(records),
    )
