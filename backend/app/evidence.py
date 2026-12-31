"""Finds quotations in the original text. It knows nothing about what they mean.

The AI model never supplies offsets. It supplies a quote and the text around it, and
this module computes code-point offsets by exact matching, or says why it cannot.
"""

from enum import StrEnum

from app.contracts import Evidence, is_blank


class EvidenceFailure(StrEnum):
    BLANK = "blank"
    NOT_FOUND = "not_found"
    AMBIGUOUS = "ambiguous"


def locate(
    source: str, quote: str, context_before: str = "", context_after: str = ""
) -> Evidence | EvidenceFailure:
    if is_blank(quote):
        return EvidenceFailure.BLANK
    starts = _occurrences(source, quote)
    if not starts:
        return EvidenceFailure.NOT_FOUND
    if len(starts) > 1:
        starts = [
            start
            for start in starts
            if _context_matches(
                source[:start], source[start + len(quote) :], context_before, context_after
            )
        ]
        # Zero matches means the context is wrong; several means it is too vague.
        if len(starts) != 1:
            return EvidenceFailure.AMBIGUOUS
    return Evidence(quote=quote, start=starts[0], end=starts[0] + len(quote))


def _occurrences(source: str, quote: str) -> list[int]:
    starts = []
    start = source.find(quote)
    while start != -1:
        starts.append(start)
        start = source.find(quote, start + 1)  # Overlaps count as occurrences.
    return starts


def _context_matches(before: str, after: str, context_before: str, context_after: str) -> bool:
    # Only whitespace touching the quote is forgiven, since models often trim it. Empty
    # context matches every occurrence, so it can never resolve an ambiguity.
    return before.rstrip().endswith(context_before.rstrip()) and after.lstrip().startswith(
        context_after.lstrip()
    )
