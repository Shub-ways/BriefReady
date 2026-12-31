import pytest

from app.evidence import EvidenceFailure, locate


@pytest.mark.parametrize(
    ("source", "quote"),
    [
        ("Hi 👋 we need a shop.", "we need a shop"),
        ("👩‍💻👩‍💻 team, हिन्दी site", "हिन्दी site"),
        ("Cafe\u0301 menu", "Cafe\u0301"),
        ("First.\r\nSecond, please!\r\n", "First.\r\nSecond"),
        ("“Smart” quotes — and dashes…", "“Smart” quotes — and"),
        ("only", "only"),
    ],
)
def test_offsets_are_code_points_of_the_exact_quote(source, quote):
    found = locate(source, quote)
    assert found.quote == quote
    assert source[found.start : found.end] == quote


@pytest.mark.parametrize(
    ("source", "quote"),
    [
        ("We need a shop.", "We want a shop"),  # reworded
        ("We need a shop.", "we need a shop"),  # case changed
        ("We need a  shop.", "We need a shop"),  # whitespace changed
        ("Don't add a blog", "Don’t add a blog"),  # punctuation changed
        ("Cafe\u0301", "Café"),  # Unicode form changed
        ("One.\r\nTwo.", "One.\nTwo."),  # line ending changed
        ("We need a shop and a blog", "We need...a blog"),  # shortened
    ],
)
def test_altered_quotes_are_not_found(source, quote):
    assert locate(source, quote) == EvidenceFailure.NOT_FOUND


@pytest.mark.parametrize("quote", ["", "  \n", "\u200b"])
def test_blank_quotes_are_rejected(quote):
    assert locate("a  \n\u200b b", quote) == EvidenceFailure.BLANK


REPEATED = "Add a login page. For staff, add a login page. For guests, add a login page."


def test_repeated_quote_without_context_is_ambiguous():
    assert locate(REPEATED, "add a login page") == EvidenceFailure.AMBIGUOUS


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("For guests, ", ""),
        ("For guests,", ""),  # the space next to the quote was trimmed
        ("For guests, ", "."),
    ],
)
def test_context_selects_the_right_occurrence(before, after):
    found = locate(REPEATED, "add a login page", before, after)
    assert found.start == REPEATED.rindex("add a login page")


@pytest.mark.parametrize(
    ("before", "after"),
    [
        (", ", "."),  # fits both
        ("  ", ""),  # no information
        ("For admins, ", ""),  # fits neither
        ("for guests, ", ""),  # inexact
        ("For guests, ", ". For"),  # the two sides disagree
    ],
)
def test_vague_or_wrong_context_never_picks_an_occurrence(before, after):
    assert locate(REPEATED, "add a login page", before, after) == EvidenceFailure.AMBIGUOUS


def test_overlapping_occurrences_are_ambiguous():
    assert locate("aaa", "aa") == EvidenceFailure.AMBIGUOUS
