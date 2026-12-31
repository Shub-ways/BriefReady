"""Assembles the brief, checklist and questions from finished records. No AI involved."""

from app.contracts import (
    BriefStatement,
    ChecklistItem,
    ClarificationQuestion,
    DeliverablesChecklist,
    Modality,
    Priority,
    ProjectBrief,
    Requirement,
    brief_section,
    is_deliverable,
)

MAX_QUESTIONS = 8


def build_brief(records: list[Requirement]) -> ProjectBrief:
    sections: dict[str, list[BriefStatement]] = {name: [] for name in ProjectBrief.model_fields}
    for record in records:
        sections[brief_section(record)].append(
            BriefStatement(text=_text(record), requirement_ids=[record.id])
        )
    return ProjectBrief(**sections)


def build_checklist(records: list[Requirement]) -> DeliverablesChecklist:
    return DeliverablesChecklist(
        items=[
            ChecklistItem(
                id=f"DEL-{number:03}",
                text=_text(record),
                modality=record.modality,
                requirement_ids=[record.id],
            )
            for number, record in enumerate(filter(is_deliverable, records), start=1)
        ]
    )


def build_questions(asked: list[tuple[str, Priority, str]]) -> list[ClarificationQuestion]:
    """Merge repeats, put the most urgent first, and keep the first MAX_QUESTIONS.

    `asked` holds (requirement id, priority, question). Leaving out a question loses no
    information: its record is still listed among the brief's open decisions.
    """
    merged: dict[str, tuple[Priority, str, list[str]]] = {}
    for requirement_id, priority, text in asked:
        key = "".join(char for char in text.casefold() if char.isalnum()) or text
        if key in merged:
            first_priority, first_text, ids = merged[key]
            merged[key] = (min(first_priority, priority), first_text, [*ids, requirement_id])
        else:
            merged[key] = (priority, text, [requirement_id])
    ranked = sorted(merged.values(), key=lambda question: question[0])
    return [
        ClarificationQuestion(
            id=f"Q-{number:03}", priority=priority, question=text, requirement_ids=ids
        )
        for number, (priority, text, ids) in enumerate(ranked[:MAX_QUESTIONS], start=1)
    ]


def _text(record: Requirement) -> str:
    # The label keeps an open item from reading as a commitment, however it is worded.
    if record.status == "missing":
        return f"Not decided: {record.claim}"
    if record.status == "unclear":
        return f"Unclear: {record.claim}"
    # A confirmed conditional item must never read as unconditional.
    if record.status == "confirmed" and record.modality == Modality.CONDITIONAL:
        if record.condition.casefold() not in record.claim.casefold():
            return f"{record.claim} (Condition: {record.condition})"
    return record.claim
