import json
from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.contracts import MAX_ORIGINAL_TEXT_LENGTH, AnalysisRequest, AnalysisResponse
from scripts.export_schema import SCHEMA_PATH, build_schema

# The emoji puts later offsets one apart in code points and UTF-16 units.
TEXT = "Hi 👋 we need a shop.\r\nNo blog. Make it modern."


def evidence(quote: str) -> list[dict]:
    start = TEXT.index(quote)
    return [{"quote": quote, "start": start, "end": start + len(quote)}]


def record(id_: str, status: str, modality: str, quote: str | None = None, **extra) -> dict:
    data = {
        "id": id_,
        "status": status,
        "category": "functional",
        "modality": modality,
        "claim": "A claim",
        "reason": "A reason",
    }
    if quote is not None:
        data |= {"evidence": evidence(quote), "condition": None}
    return data | extra


@pytest.fixture
def payload() -> dict:
    return deepcopy(
        {
            "original_text": TEXT,
            "state": "complete",
            "issues": [],
            "requirements": [
                record("REQ-001", "confirmed", "required", "we need a shop"),
                record("REQ-002", "confirmed", "excluded", "No blog"),
                record("REQ-003", "unclear", "undetermined", "Make it modern"),
                record("REQ-004", "missing", "undetermined"),
            ],
            "questions": [
                {
                    "id": "Q-001",
                    "priority": "P1",
                    "question": "What is the deadline?",
                    "requirement_ids": ["REQ-003", "REQ-004"],
                }
            ],
            "brief": {
                "objective": [],
                "confirmed_requirements": [
                    {"text": "A shop.", "requirement_ids": ["REQ-001"]}
                ],
                "exclusions": [{"text": "No blog.", "requirement_ids": ["REQ-002"]}],
                "conditional": [],
                "optional": [],
                "open_decisions": [
                    {"text": "Modern.", "requirement_ids": ["REQ-003"]},
                    {"text": "Deadline.", "requirement_ids": ["REQ-004"]},
                ],
            },
            "checklist": {
                "items": [
                    {
                        "id": "DEL-001",
                        "text": "Shop",
                        "modality": "required",
                        "requirement_ids": ["REQ-001"],
                    }
                ]
            },
        }
    )


def move_in_brief(payload: dict, source: str, target: str) -> None:
    payload["brief"][target].append(payload["brief"][source].pop(0))


def assert_invalid(payload: dict, match: str) -> None:
    with pytest.raises(ValidationError, match=match):
        AnalysisResponse.model_validate(payload)


def test_valid_response_round_trips(payload):
    response = AnalysisResponse.model_validate(payload)
    assert response.model_dump(mode="json") == payload
    assert AnalysisResponse.model_validate_json(response.model_dump_json()) == response


def test_length_limit_counts_code_points():
    text = "👋" * MAX_ORIGINAL_TEXT_LENGTH
    assert AnalysisRequest(original_text=text).original_text == text
    with pytest.raises(ValidationError):
        AnalysisRequest(original_text=text + "a")


def test_offsets_are_code_points(payload):
    item = AnalysisResponse.model_validate(payload).requirements[0].evidence[0]
    assert (item.start, item.end) == (5, 19)
    assert TEXT[item.start : item.end] == "we need a shop"


def test_utf16_offsets_are_rejected(payload):
    item = payload["requirements"][0]["evidence"][0]
    item["start"] += 1
    item["end"] += 1
    assert_invalid(payload, "does not match original_text")


def test_altered_quote_is_rejected(payload):
    payload["requirements"][0]["evidence"][0]["quote"] = "We need a shop"
    assert_invalid(payload, "does not match original_text")


def test_offset_span_must_match_quote_length(payload):
    payload["requirements"][0]["evidence"][0]["end"] += 1
    assert_invalid(payload, "quote length")


@pytest.mark.parametrize("index", [0, 2])
def test_confirmed_and_unclear_need_evidence(payload, index):
    payload["requirements"][index]["evidence"] = []
    assert_invalid(payload, "at least 1 item")


def test_missing_cannot_carry_evidence(payload):
    payload["requirements"][3]["evidence"] = evidence("No blog")
    assert_invalid(payload, "Extra inputs")


def test_missing_needs_a_reason(payload):
    payload["requirements"][3]["reason"] = " "
    assert_invalid(payload, "visible characters")


@pytest.mark.parametrize(("index", "modality"), [(0, "undetermined"), (3, "required")])
def test_modality_must_suit_status(payload, index, modality):
    payload["requirements"][index]["modality"] = modality
    assert_invalid(payload, "modality")


def test_conditional_needs_a_condition(payload):
    payload["requirements"][0]["modality"] = "conditional"
    assert_invalid(payload, "condition must be set")
    payload["requirements"][0]["condition"] = "If the budget allows"
    payload["checklist"]["items"][0]["modality"] = "conditional"
    move_in_brief(payload, "confirmed_requirements", "conditional")
    AnalysisResponse.model_validate(payload)


def test_condition_without_conditional_modality_is_rejected(payload):
    payload["requirements"][0]["condition"] = "If the budget allows"
    assert_invalid(payload, "condition must be set")


def test_confidence_scores_are_rejected(payload):
    payload["requirements"][0]["confidence"] = 0.9
    assert_invalid(payload, "Extra inputs")


@pytest.mark.parametrize("bad_id", ["REQ-001", "REQ-999"])
def test_questions_reference_unresolved_records(payload, bad_id):
    payload["questions"][0]["requirement_ids"] = [bad_id]
    assert_invalid(payload, "ineligible")


@pytest.mark.parametrize("bad_id", ["REQ-002", "REQ-003", "REQ-004", "REQ-999"])
def test_brief_sections_hold_only_their_own_records(payload, bad_id):
    payload["brief"]["confirmed_requirements"][0]["requirement_ids"] = [bad_id]
    assert_invalid(payload, "'confirmed_requirements' does not match")


@pytest.mark.parametrize("section", ["confirmed_requirements", "exclusions", "open_decisions"])
def test_brief_cannot_omit_a_record(payload, section):
    payload["brief"][section].pop()
    assert_invalid(payload, f"'{section}' does not match")


def test_brief_cannot_repeat_a_record(payload):
    payload["brief"]["exclusions"] *= 2
    assert_invalid(payload, "'exclusions' does not match")


def test_checklist_cannot_omit_a_deliverable(payload):
    payload["checklist"]["items"] = []
    assert_invalid(payload, "checklist does not match")


@pytest.mark.parametrize("category", ["context", "timeline", "budget"])
def test_non_work_categories_are_not_deliverables(payload, category):
    payload["requirements"][0]["category"] = category
    assert_invalid(payload, "checklist does not match")
    payload["checklist"]["items"] = []
    AnalysisResponse.model_validate(payload)


@pytest.mark.parametrize("bad_id", ["REQ-003", "REQ-004", "REQ-999"])
def test_checklist_references_confirmed_records(payload, bad_id):
    payload["checklist"]["items"][0]["requirement_ids"] = [bad_id]
    assert_invalid(payload, "ineligible")


def test_checklist_cannot_contain_exclusions(payload):
    item = payload["checklist"]["items"][0]
    item["requirement_ids"] = ["REQ-002"]
    assert_invalid(payload, "modality differs")
    item["modality"] = "excluded"
    assert_invalid(payload, r"checklist\.items\.0\.modality")


@pytest.mark.parametrize(
    ("modality", "condition"), [("optional", None), ("conditional", "If the budget allows")]
)
def test_checklist_cannot_present_non_mandatory_items_as_required(
    payload, modality, condition
):
    payload["requirements"][0] |= {"modality": modality, "condition": condition}
    assert_invalid(payload, "modality differs")
    payload["checklist"]["items"][0]["modality"] = modality
    move_in_brief(payload, "confirmed_requirements", modality)
    AnalysisResponse.model_validate(payload)


def test_checklist_item_cannot_mix_modalities(payload):
    payload["requirements"].append(record("REQ-005", "confirmed", "optional", "a shop"))
    payload["checklist"]["items"][0]["requirement_ids"].append("REQ-005")
    assert_invalid(payload, "modality differs")


def test_repeated_references_are_rejected(payload):
    payload["questions"][0]["requirement_ids"] = ["REQ-004", "REQ-004"]
    assert_invalid(payload, "must be unique")


def test_repeated_evidence_is_rejected(payload):
    payload["requirements"][0]["evidence"] *= 2
    assert_invalid(payload, "must be unique")


def test_invisible_evidence_is_rejected(payload):
    payload["original_text"] = TEXT + "\u200b"
    payload["requirements"][0]["evidence"] = [
        {"quote": "\u200b", "start": len(TEXT), "end": len(TEXT) + 1}
    ]
    assert_invalid(payload, "visible characters")


@pytest.mark.parametrize("state", ["complete", "partial"])
def test_result_without_requirements_is_rejected(payload, state):
    issue = {"stage": "extraction", "code": "stage_failed", "message": "Timed out"}
    payload |= {
        "state": state,
        "issues": [issue] if state == "partial" else [],
        "requirements": [],
        "questions": [],
        "brief": None if state == "partial" else payload["brief"],
        "checklist": None if state == "partial" else payload["checklist"],
    }
    assert_invalid(payload, "at least 1 item")


def test_duplicate_ids_are_rejected(payload):
    payload["requirements"][1]["id"] = "REQ-001"
    assert_invalid(payload, "must be unique")


def test_partial_state_must_be_explained(payload):
    payload["state"] = "partial"
    assert_invalid(payload, "no issues")


def test_issues_cannot_hide_behind_complete(payload):
    payload["issues"] = [{"stage": "review", "code": "stage_failed", "message": "Timed out"}]
    assert_invalid(payload, "no issues")


def test_brief_may_be_absent_only_when_partial(payload):
    payload["brief"] = payload["checklist"] = None
    assert_invalid(payload, "must include a brief")
    payload["state"] = "partial"
    payload["issues"] = [{"stage": "review", "code": "stage_failed", "message": "Timed out"}]
    AnalysisResponse.model_validate(payload)


def test_validation_errors_do_not_leak_client_text(payload):
    payload["requirements"][0]["evidence"][0]["quote"] = "SENSITIVE"
    with pytest.raises(ValidationError) as caught:
        AnalysisResponse.model_validate(payload)
    assert "SENSITIVE" not in str(caught.value)


def test_exported_schema_is_current():
    assert json.loads(SCHEMA_PATH.read_text(encoding="utf-8")) == build_schema()
