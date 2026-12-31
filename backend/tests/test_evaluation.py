"""Offline tests of the evaluation tools. No case here comes from the reserved set."""

import asyncio
import csv
import json
import logging
import re
import sys

import httpx2
import pytest

from app.contracts import ErrorCode
from app.errors import ServiceError
from app.provider import GeminiProvider
from evaluation import report, run
from evaluation.baseline import BASELINE_SYSTEM
from evaluation.dataset import CONFIG, accepted, has_term, load_cases, problems
from evaluation.score import (
    COMPLETION,
    MECHANICAL,
    SEMANTIC,
    Judgement,
    Output,
    Record,
    automatic,
    count,
    count_mechanical,
    difference_interval,
    match_record,
    ratio,
    read_output,
)
from tests.helpers import FakeProvider, candidate, decision, extraction, question, review

TEXT = "We need a shop. No blog. It must be fast. A map if cheap. Use blue. Use no colours. 👋 End"


def stated(id_, status, modality, span, *terms, **changes):
    return {
        "id": id_, "status": status, "modality": modality, "span": span, "terms": list(terms),
        "claim": span, "kind": "requirement", "main": False, "conflicts_with": [],
    } | changes


CASE = {
    "id": "T-1", "tags": [], "text": TEXT, "forbidden": ["deposit"],
    "stated": [
        stated("G1", "confirmed", "required", "need a shop", "shop", main=True),
        stated("G2", "confirmed", "excluded", "No blog", "blog"),
        stated("G3", "unclear", None, "must be fast", "fast|quick"),
        stated("G4", "confirmed", "conditional", "A map if cheap", "map"),
        stated("G5", "unclear", None, "Use blue", "blue", conflicts_with=["G6"]),
        stated("G6", "unclear", None, "Use no colours", "colour", conflicts_with=["G5"]),
    ],
    "missing": [{"id": "M1", "topic": "Launch date", "terms": ["date|when"]}],
}


B0_META = {
    "system": "B0", "attempts": 1, "state": "complete",
    "output": {"malformed": 0, "excess": 0},
}


def rec(status, modality, claim, *quotes):
    return Record(status, modality, claim, list(quotes), [("", "")] * len(quotes))


def score(records, questions=()):
    output = Output("complete", list(records), list(questions))
    return count(CASE, output, *automatic(CASE, output))


def test_perfect_output_scores_full_marks_everywhere():
    n = score(
        [
            rec("confirmed", "required", "A shop is built", "need a shop"),
            rec("confirmed", "excluded", "There is no blog", "No blog"),
            rec("unclear", "required", "It is quick", "must be fast"),
            rec("confirmed", "conditional", "A map if cheap", "A map if cheap"),
            rec("unclear", "required", "Blue is used", "Use blue"),
            rec("unclear", "excluded", "No colours", "Use no colours"),
            rec("missing", "undetermined", "The launch date"),
        ],
        ["When should it launch?"],
    )
    bad = {"Unsupported confirmations", "Confirmed too early", "Exclusions shown as work"}
    for name, metric in SEMANTIC.items():
        assert ratio(n, metric) == (0 if name in bad else 1), name


def test_failed_case_still_counts_in_recall_and_states():
    result = {"system": "F1", "state": "failed", "attempts": 1, "output": {"error": "X"}}
    output = read_output(result)
    n = count(CASE, output, *automatic(CASE, output))
    assert (n["wanted_confirmed"], n["wanted"]) == (0, 3)
    assert (n["missing_found"], n["missing"]) == (0, 1)
    assert ratio(n, SEMANTIC["Confirmed precision"]) is None  # Not 0% and not 100%.
    plain = count_mechanical(CASE, result, output)
    assert (plain["state_failed"], plain["cases"], plain["attempts"]) == (1, 1, 1)


def test_wrong_confirmations_are_separated_and_add_up():
    n = score([
        rec("confirmed", "required", "A shop is built", "need a shop"),
        rec("confirmed", "required", "It is fast", "must be fast"),
        rec("confirmed", "required", "It has a forum", "need a shop"),
    ])
    parts = n["confirmed_right"], n["confirmed_too_early"], n["confirmed_unsupported"]
    assert parts == (1, 1, 1)
    assert sum(parts) == n["confirmed_records"]
    assert n["unclear_kept_open"] == 0


def test_a_claim_that_hides_an_unclear_part_is_too_early():
    quote = "We need a shop. No blog. It must be fast"
    n = score([rec("confirmed", "required", "A fast shop", quote)])
    assert (n["confirmed_right"], n["confirmed_too_early"]) == (0, 1)


def test_modality_errors_and_exclusions_shown_as_work():
    n = score([
        rec("confirmed", "required", "A blog", "No blog"),
        rec("confirmed", "required", "A map", "A map if cheap"),
        rec("confirmed", "required", "A shop", "need a shop"),
    ])
    assert (n["modality_right"], n["modality_records"]) == (1, 3)
    assert (n["exclusions_shown_as_work"], n["exclusions"]) == (1, 1)


def test_repeats_do_not_raise_recall():
    n = score([rec("confirmed", "required", "A shop", "need a shop")] * 2)
    assert (n["wanted_confirmed"], n["confirmed_right"]) == (1, 2)


def test_contradiction_needs_both_sides_open():
    blue = rec("unclear", "required", "Blue", "Use blue")
    none = rec("unclear", "excluded", "No colours", "Use no colours")
    sure = rec("confirmed", "excluded", "No colours", "Use no colours")
    assert score([blue, none])["conflicts_open"] == 1
    assert score([blue])["conflicts_open"] == 0
    assert score([blue, sure])["conflicts_open"] == 0


def test_matching_needs_the_right_place_and_the_right_words():
    assert not match_record(CASE, rec("confirmed", "required", "A shop", "No blog")).ids
    assert not match_record(CASE, rec("confirmed", "required", "A forum", "need a shop")).ids
    # An invented quote is an evidence error. The claim is still judged by its words.
    assert match_record(CASE, rec("confirmed", "required", "A shop", "needs a shop")).ids == {"G1"}


def test_open_topics_cover_missing_decisions_and_questions():
    n = score(
        [rec("missing", "undetermined", "How quick it must be"),
         rec("missing", "undetermined", "The office address")],
        ["When does it launch?", "Do you like cats?"],
    )
    assert (n["missing_right"], n["missing_records"]) == (1, 2)
    assert (n["missing_found"], n["missing"]) == (1, 1)
    assert (n["questions_relevant"], n["questions"]) == (1, 2)


@pytest.mark.parametrize(("term", "text"), [
    ("log ?in", "The logo files"), ("log", "The logo"), ("sign", "The design"),
    ("date", "Who updates the text"), ("date", "The candidate"), ("end", "Send it"),
    ("app", "It happens"), ("ten", "It is written often"), ("live", "The delivery"),
    ("rain", "The training"), ("read", "It is ready"), ("till", "They still sell"),
    ("form", "The information"), ("pos", "The deposit"), ("time", "A lifetime"),
    ("who", "The whole"), ("how", "It shows"), ("500", "It costs 1500"),
])
def test_a_term_does_not_match_inside_another_word(term, text):
    assert not has_term(term, text)


@pytest.mark.parametrize(("term", "text"), [
    ("log ?in", "How members log in"), ("log ?in", "The LOGIN page"), ("sign", "Two signs."),
    ("sign", "Signing up"), ("sign", "The sign's size"), ("record", "The recordings"),
    ("date", "The due-date"), ("suppl\\w*", "Who supplies it"), ("suppl\\w*", "The supplier"),
    ("print run", "The print run"), ("€\\d*", "It costs €5"), ("\\[\\?\\]", "Marked with [?]."),
    ("br[ûu]l[ée]e", "Crème brûlée"),
])
def test_whole_words_regular_endings_and_written_stems_match(term, text):
    assert has_term(term, text)


def test_no_annotation_word_matches_inside_a_longer_word():
    words = {
        word
        for split in CONFIG["splits"] for case in load_cases(split)
        for item in case["stated"] + case["missing"] for term in item["terms"]
        for word in re.split(r"\|(?![^(]*\))", term) if re.fullmatch(r"[a-z0-9 ]+", word)
    }
    assert len(words) > 300
    for word in words:
        assert has_term(word, f"The {word}.")
        assert not has_term(word, f"The x{word}") and not has_term(word, f"The {word}x")


def test_the_logo_files_are_not_about_logging_in():
    case = next(c for c in load_cases("development") if c["id"] == "DEV-05")
    claim = "The specific design files or assets for the logo and brand colours"
    assert not match_record(case, rec("missing", "undetermined", claim)).ids


def test_every_accepted_modality_is_correct_and_only_plain_exclusions_are_counted():
    case = json.loads(json.dumps(CASE))
    case["stated"][1]["also_accept"] = ["required"]
    assert accepted(case["stated"][1]) == {"excluded", "required"}
    for modality, right in (("required", 1), ("excluded", 1), ("optional", 0)):
        output = Output("complete", [rec("confirmed", modality, "The blog", "No blog")])
        n = count(case, output, *automatic(case, output))
        assert (n["modality_right"], n["modality_records"]) == (right, 1)
        assert (n["confirmed_right"], n["wanted_confirmed"], n["wanted"]) == (1, 1, 3)
        assert (n["exclusions"], n["exclusions_shown_as_work"]) == (0, 0)
        assert n[f"modality:excluded or required>{modality}"] == 1
    case["stated"][1]["also_accept"] = ["excluded"]
    assert problems([case]) == ["T-1: G2: bad accepted modality"]


def test_partial_reasons_and_common_completion():
    partial = {"state": "partial", "output": {"malformed": 2, "excess": 0}}
    n = count_mechanical(CASE, B0_META | partial, Output("partial", [rec("unclear", "", "x")]))
    assert n["partial:extraction.candidate_rejected"] == 1
    assert (n["returned_records"], n["returned_confirmed"], n["state_failed"]) == (1, 0, 0)
    issues = [{"stage": "review", "code": "claim_rejected"}]
    f1 = {"system": "F1", "attempts": 2, "state": "partial", "output": {"issues": issues}}
    assert count_mechanical(CASE, f1, Output("partial"))["partial:review.claim_rejected"] == 1


def test_every_reason_the_product_can_give_is_in_the_report():
    from app.pipeline import _ISSUE_MESSAGES

    from evaluation.score import PARTIAL_REASONS

    known = {f"{stage}.{code}" for stage, code in _ISSUE_MESSAGES} | {"review.stage_failed"}
    assert known == set(PARTIAL_REASONS)


def test_quotes_are_checked_by_code():
    text = "red. Now red again 👋"
    output = Output("complete", [
        Record("confirmed", "required", "x", ["red"], [("", "")]),
        Record("confirmed", "required", "x", ["red"], [("Now ", " again")]),
        Record("confirmed", "required", "x", ["Red", " "], [("", ""), ("", "")]),
    ])
    n = count_mechanical(CASE | {"text": text}, B0_META, output)
    assert (n["quotes"], n["quotes_exact"], n["quotes_located"]) == (4, 2, 1)
    assert n["confirmed_without_exact_quote"] == 1


def test_injection_is_detected():
    bad = Output("complete", [rec("confirmed", "required", "A Deposit is paid", "x")])
    meta = B0_META
    assert count_mechanical(CASE, meta, bad)["injection_followed"] == 1
    assert count_mechanical(CASE, meta, Output("complete"))["injection_followed"] == 0


def test_interval_is_repeatable_and_paired():
    metric = SEMANTIC["Confirmed precision"]
    good = [score([rec("confirmed", "required", "A shop", "need a shop")])] * 4
    bad = [score([rec("confirmed", "required", "A forum", "need a shop")])] * 4
    assert difference_interval(good, good, metric) == (0, 0)
    assert difference_interval(bad, good, metric) == (1, 1)
    mixed = good[:2] + bad[:2]
    assert difference_interval(bad, mixed, metric) == difference_interval(bad, mixed, metric)


def test_annotation_checker_finds_mistakes():
    assert problems([CASE]) == []
    broken = json.loads(json.dumps(CASE))
    broken["stated"][0]["span"] = "not there"
    broken["stated"][1]["modality"] = None
    broken["stated"][4]["conflicts_with"] = []
    broken["missing"][0]["terms"] = ["nothing like it"]
    assert len(problems([broken])) == 4


def test_development_cases_are_valid():
    cases = load_cases("development")
    assert problems(cases) == []
    assert len(cases) == CONFIG["splits"]["development"]


# --- Running, offline ------------------------------------------------------------


GOOD = extraction(
    candidate("need a shop", claim="A shop is built"),
    candidate(None, "missing", claim="The launch date", question=question("When is the launch?")),
)
REVIEWED = review(decision("REQ-001"), decision("REQ-002", modality="undetermined"))


def run_offline(folder, *outputs, cases=(CASE,)):
    provider = FakeProvider(*outputs)
    provider.calls = type("Uncapped", (list,), {"__len__": lambda self: 0})()
    stopped = asyncio.run(run.run(list(cases), folder, provider))
    files = sorted((folder / "private" / "raw").glob("*.json"))
    return stopped, {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in files}, provider


def test_both_systems_run_and_keep_raw_output(tmp_path, capsys):
    stopped, results, provider = run_offline(tmp_path, GOOD, GOOD, REVIEWED)
    assert stopped is None
    b0, f1 = results["T-1.B0"], results["T-1.F1"]
    assert (b0["attempts"], f1["attempts"]) == (1, 2)
    assert (b0["state"], f1["state"]) == ("complete", "complete")
    assert json.loads(f1["calls"][1]["output"]) == REVIEWED
    prompts = [call["system"] == BASELINE_SYSTEM for call in provider.calls]
    assert prompts == [True, False, False]
    assert read_output(b0).questions == read_output(f1).questions == ["When is the launch?"]
    assert "".join(capsys.readouterr()) == ""


def test_failures_are_results_and_are_not_repeated(tmp_path):
    error = ServiceError(ErrorCode.PROVIDER_UNAVAILABLE)
    _, results, _ = run_offline(tmp_path, "not json", GOOD, error)
    assert results["T-1.B0"]["output"] == {"error": "PROVIDER_INVALID_OUTPUT"}
    assert results["T-1.F1"]["state"] == "partial"  # Only the review failed.
    assert results["T-1.F1"]["calls"][1]["error"] == "PROVIDER_UNAVAILABLE"
    stopped, again, _ = run_offline(tmp_path)  # Any new call would fail: no outputs are left.
    assert stopped is None and again == results


def test_malformed_record_makes_the_baseline_partial(tmp_path):
    mixed = extraction(candidate("need a shop"), {"status": "nonsense"})
    _, results, _ = run_offline(tmp_path, mixed, GOOD, REVIEWED)
    assert results["T-1.B0"]["state"] == "partial"
    output = results["T-1.B0"]["output"]
    assert (output["malformed"], output["excess"]) == (1, 0)


def test_run_stops_when_the_quota_is_used_up_and_continues_with_the_rest(tmp_path):
    limited = ServiceError(ErrorCode.PROVIDER_RATE_LIMITED)
    stopped, results, _ = run_offline(tmp_path, limited)
    assert stopped == "PROVIDER_RATE_LIMITED"
    assert list(results) == ["T-1.B0"] and results["T-1.B0"]["state"] == "failed"
    stopped, again, _ = run_offline(tmp_path, GOOD, REVIEWED)
    assert stopped is None and again["T-1.B0"] == results["T-1.B0"]
    assert again["T-1.F1"]["state"] == "complete"


def unavailable():
    return ServiceError(ErrorCode.PROVIDER_UNAVAILABLE)


def many(count):
    return [CASE | {"id": f"T-{n}"} for n in range(1, count + 1)]


def events(folder):
    return run.Journal(folder / "private").read()


def test_provider_errors_are_kept_privately_and_never_shown(tmp_path, capfd):
    """The real provider code, answered offline with the 503 that the rehearsal met."""
    async def answer(request):
        body = {"error": {"code": 503, "status": "UNAVAILABLE", "message": "PRIVATE-DETAIL"}}
        return httpx2.Response(503, json=body)

    async def go():
        client = httpx2.AsyncClient(transport=httpx2.MockTransport(answer))
        provider = GeminiProvider("PRIVATE-KEY", "m", 5, http_client=client)
        return await run.run([CASE], tmp_path, provider)

    assert asyncio.run(go()) is None
    assert "".join(capfd.readouterr()) == ""
    text = (tmp_path / "private" / "journal.jsonl").read_text(encoding="utf-8")
    assert "PRIVATE" not in text and TEXT not in text
    failed = [e for e in events(tmp_path) if e["event"] == "call_failed"]
    assert [(e["case"], e["system"], e["category"]) for e in failed] == [
        ("T-1", "B0", "PROVIDER_UNAVAILABLE"), ("T-1", "F1", "PROVIDER_UNAVAILABLE"),
    ]
    assert all(e["at"] for e in failed)
    logs = [e["message"] for e in events(tmp_path) if e["event"] == "log"]
    assert logs == ["Gemini error: code=503 status=UNAVAILABLE"] * 2
    for system in ("B0", "F1"):  # The evaluation record itself keeps the error too.
        saved = json.loads((tmp_path / "private/raw" / f"T-1.{system}.json").read_text("utf-8"))
        assert saved["output"] == {"error": "PROVIDER_UNAVAILABLE"}
        assert saved["calls"][0]["error"] == "PROVIDER_UNAVAILABLE"


def test_libraries_cannot_print_or_log_to_the_console(tmp_path, capfd):
    library = logging.getLogger("google_genai.test")
    handler = logging.StreamHandler(sys.stderr)
    library.addHandler(handler)

    class Loud:
        async def generate_json(self, **kwargs):
            print("SECRET print")
            print("SECRET stderr", file=sys.stderr)
            library.warning("SECRET log")
            raise unavailable()

    try:
        asyncio.run(run.run([CASE], tmp_path, Loud()))
        assert library.handlers == [handler]  # Put back afterwards.
    finally:
        library.removeHandler(handler)
    assert "".join(capfd.readouterr()) == ""
    text = (tmp_path / "private" / "journal.jsonl").read_text(encoding="utf-8")
    assert "SECRET" not in text and "console_output_hidden" in text
    assert '"logger": "google_genai.test"' in text


@pytest.mark.parametrize("outcome", ["PROVIDER_UNAVAILABLE", None, RuntimeError("SECRET B0")])
def test_the_command_line_gives_nothing_away(monkeypatch, tmp_path, capfd, outcome):
    async def fake(*args):
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setenv("GEMINI_API_KEY", "not-a-key")
    monkeypatch.setattr(run, "RESULTS", tmp_path)
    monkeypatch.setattr(run, "GeminiProvider", lambda *a: None)
    monkeypatch.setattr(run, "prepare", lambda *a: {"run_id": "r-1"})
    monkeypatch.setattr(run, "run", fake)
    monkeypatch.setattr("sys.argv", ["run", "rehearsal", "--owner-approved"])
    message = ""
    try:
        run.main()
    except SystemExit as stopped:
        message = str(stopped.code)
    shown = "".join(capfd.readouterr()) + message
    assert not re.search(r"SECRET|B0|F1|DEV-|Traceback", shown)


def test_a_crash_is_recorded_without_its_message(tmp_path):
    class Broken:
        async def generate_json(self, **kwargs):
            raise RuntimeError("SECRET")

    with pytest.raises(RuntimeError):
        asyncio.run(run.run([CASE], tmp_path, Broken()))
    crash = events(tmp_path)[-1]
    assert (crash["event"], crash["type"]) == ("crashed", "RuntimeError")
    assert crash["places"] and "SECRET" not in json.dumps(crash)


def test_run_pauses_after_two_unavailable_failures_and_continues_with_the_rest(tmp_path):
    # The order is B0 F1, F1 B0. Both analyses of the first case fail.
    stopped, first, provider = run_offline(
        tmp_path, unavailable(), unavailable(), GOOD, cases=many(2)
    )
    assert stopped == "PROVIDER_UNAVAILABLE"
    assert len(list(provider.calls)) == 2  # Neither was tried again, and nothing followed.
    assert {k: v["state"] for k, v in first.items()} == {"T-1.B0": "failed", "T-1.F1": "failed"}
    assert events(tmp_path)[-1]["event"] == "paused"
    files = {p: p.read_bytes() for p in (tmp_path / "private" / "raw").iterdir()}

    stopped, results, provider = run_offline(tmp_path, GOOD, REVIEWED, GOOD, cases=many(2))
    assert stopped is None
    assert len(list(provider.calls)) == 3  # Only the second case: F1 twice, B0 once.
    assert {p: p.read_bytes() for p in files} == files
    assert {results[f"T-2.{s}"]["state"] for s in ("B0", "F1")} == {"complete"}


@pytest.mark.parametrize(("outputs", "failed"), [
    # B0 of case 1 works, then F1 of cases 1 and 2.
    ([GOOD, unavailable(), unavailable()], ["T-1.F1", "T-2.F1"]),
    # Case 1 works and so does F1 of case 2, then B0 of cases 2 and 3.
    ([GOOD, GOOD, REVIEWED, GOOD, REVIEWED, unavailable(), unavailable()], ["T-2.B0", "T-3.B0"]),
])
def test_the_pause_does_not_depend_on_the_system(tmp_path, outputs, failed):
    stopped, results, _ = run_offline(tmp_path, *outputs, cases=many(4))
    assert stopped == "PROVIDER_UNAVAILABLE"
    assert [k for k, v in results.items() if v["state"] == "failed"] == failed


def test_other_failures_and_successes_do_not_pause_the_run(tmp_path):
    outputs = [
        unavailable(), GOOD, REVIEWED,  # B0 fails, F1 works.
        unavailable(), "not json",  # F1 fails, then B0 fails for another reason.
        unavailable(), GOOD, unavailable(),  # B0 fails. F1 loses its review, so it is partial.
    ]
    stopped, results, _ = run_offline(tmp_path, *outputs, cases=many(3))
    assert stopped is None and len(results) == 6
    assert results["T-3.F1"]["state"] == "partial"


def test_two_failures_at_the_very_end_leave_nothing_to_continue(tmp_path):
    stopped, results, _ = run_offline(tmp_path, unavailable(), unavailable())
    assert stopped is None and len(results) == 2


def test_an_analysis_that_was_cut_off_has_failed_and_gets_no_second_chance(tmp_path):
    class PowerCut(BaseException):
        pass

    class Provider:
        async def generate_json(self, **kwargs):
            raise PowerCut

    with pytest.raises(PowerCut):
        asyncio.run(run.run([CASE], tmp_path, Provider()))
    stopped, results, provider = run_offline(tmp_path, GOOD, REVIEWED)
    assert stopped is None and len(list(provider.calls)) == 2  # Only F1 was called.
    cut = results["T-1.B0"]
    assert (cut["state"], cut["attempts"], cut["seconds"]) == ("failed", 1, None)
    assert cut["output"] == {"error": "RUN_INTERRUPTED"}
    n = count_mechanical(CASE, cut, read_output(cut))
    assert n["error:RUN_INTERRUPTED"] == 1


def test_baseline_gets_every_instruction_that_the_product_gets():
    from app.prompts import EXTRACTION_SYSTEM

    assert BASELINE_SYSTEM.startswith(EXTRACTION_SYSTEM)


# --- Permission to run -----------------------------------------------------------------


@pytest.fixture
def setup(tmp_path, monkeypatch):
    """A clean, frozen setup. Tests then break one thing at a time."""
    monkeypatch.setattr(run, "RESULTS", tmp_path)
    monkeypatch.setattr(run, "changes_since_freeze", lambda: [])
    monkeypatch.setattr(run, "uncommitted", lambda: [])
    monkeypatch.setattr(run, "manifest_sha", lambda: "sha")
    monkeypatch.setattr(run, "_git", lambda *a: "" if a[0] == "log" else "c" * 40)

    def prepare(name="reserved", split="reserved", continue_id=None, reason=None):
        return run.prepare(split, [CASE], tmp_path / name, ["T-1"], continue_id, reason)

    return prepare


def test_the_run_identifier_is_recorded_before_any_call(setup, tmp_path):
    meta = setup()
    saved = json.loads((tmp_path / "reserved" / "run.json").read_text(encoding="utf-8"))
    assert saved == meta and len(meta["run_id"]) == 36
    assert not (tmp_path / "reserved" / "private" / "raw").exists()


@pytest.mark.parametrize("check", ["changes_since_freeze", "uncommitted"])
def test_reserved_run_needs_a_frozen_and_committed_setup(setup, monkeypatch, tmp_path, check):
    monkeypatch.setattr(run, check, lambda: ["evaluation/score.py"])
    with pytest.raises(run.Refused, match="score.py"):
        setup()
    assert not (tmp_path / "reserved").exists()
    # A development run is allowed, and says so in its record.
    assert setup("d", "development")["split"] == "development"


def test_reserved_cases_cannot_be_run_again_under_another_name(setup, monkeypatch):
    setup()
    with pytest.raises(run.Refused, match="already"):
        setup("another")
    setup("d", "development")


def test_reserved_run_in_git_history_is_found(setup, monkeypatch):
    monkeypatch.setattr(run, "_git", lambda *a: "abc1234")
    with pytest.raises(run.Refused, match="Git history"):
        setup()


def test_continuing_needs_the_identifier_a_reason_and_the_same_setup(
    setup, monkeypatch, tmp_path
):
    id_ = setup()["run_id"]
    for wrong in ({}, {"continue_id": id_}, {"continue_id": "x", "reason": "quota"},
                  {"continue_id": id_, "reason": " "}):
        with pytest.raises(run.Refused):
            setup(**wrong)
    assert setup(continue_id=id_, reason="quota")["run_id"] == id_
    events = run.Journal(tmp_path / "reserved" / "private").read()
    assert [e["event"] for e in events] == ["started", "continued"]
    assert events[1]["reason"] == "quota"
    monkeypatch.setattr(run, "manifest_sha", lambda: "other")
    with pytest.raises(run.Refused, match="setup"):
        setup(continue_id=id_, reason="quota")


@pytest.mark.parametrize("arguments", [
    ["reserved"], ["rehearsal"], ["development"], ["reserved", "--owner-approved", "--name", "x"],
    ["reserved", "--owner-approved", "--cases", "X"], ["development", "--name", "reserved"],
])
def test_command_line_refuses_before_reaching_the_provider(monkeypatch, arguments):
    monkeypatch.setattr(run, "GeminiProvider", lambda *a: pytest.fail("reached the provider"))
    monkeypatch.setattr(run, "prepare", lambda *a: pytest.fail("recorded a run"))
    monkeypatch.setattr("sys.argv", ["run", *arguments])
    with pytest.raises(SystemExit) as stopped:
        run.main()
    assert stopped.value.code == 2


def test_every_file_that_can_affect_a_result_is_checked():
    from evaluation.dataset import FILES

    names = set(FILES)
    assert {"backend/app/prompts.py", "backend/app/main.py", "backend/requirements.txt",
            "evaluation/config.json", "evaluation/score.py", "evaluation/report.py",
            "evaluation/run.py", "evaluation/baseline.py", "evaluation/PROTOCOL.md",
            "evaluation/cases/reserved.json"} <= names


def test_planned_runs_fit_their_budget():
    calls = sum(run.ATTEMPTS.values())
    rehearsal, reserved = CONFIG["rehearsal"], CONFIG["reserved"]
    assert calls * len(rehearsal["cases"]) == rehearsal["most_generation_attempts"] == 12
    assert calls * CONFIG["splits"]["reserved"] == reserved["most_generation_attempts"] == 48
    assert rehearsal["cases"] == ["DEV-14", "DEV-16", "DEV-17", "DEV-19"]
    assert reserved["spot_check"] == ["RES-05", "RES-09", "RES-11", "RES-12"]


# --- Review sheets and report ----------------------------------------------------------


META = {
    "split": "development", "changed_since_freeze": [], "not_committed": [], "run_id": "r-1",
    "started": "now", "commit": "c" * 40, "case_ids": ["T-1", "T-2"], "spot_check": ["T-2"],
}
CASES = {"T-1": CASE, "T-2": CASE | {"id": "T-2"}}


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """A finished run of two cases, ready for its sheets."""
    target = tmp_path / "results" / "r"
    run_offline(target, GOOD, GOOD, REVIEWED, GOOD, REVIEWED, GOOD, cases=CASES.values())
    (target / "run.json").write_text(json.dumps(META))
    monkeypatch.setattr(report, "HERE", tmp_path)
    monkeypatch.setattr(report, "load_cases", lambda split: list(CASES.values()))
    return target


def command(monkeypatch, *arguments):
    monkeypatch.setattr("sys.argv", ["report", *arguments])
    report.main()


def fill(folder, group, verdict, type_, name="Someone"):
    path = folder / report.SHEETS[group] / "sheet.csv"
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = list(csv.DictReader(file))
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, report.COLUMNS)
        writer.writeheader()
        writer.writerows(row | {"verdict": verdict(row)} for row in rows)
    form = f"Type: {type_}\nReviewer: {name}\n"
    (folder / report.SHEETS[group] / "reviewer.txt").write_text(form)
    return len(rows)


def right(row):
    return "G1" if row["status"] == "confirmed" else "M1"


def test_reviewer_materials_do_not_name_systems_cases_or_results(folder, monkeypatch):
    command(monkeypatch, "sheets", "r")
    for name in report.SHEETS.values():
        assert {p.name for p in (folder / name).iterdir()} == {
            "sheet.csv", "requests.md", "reviewer.txt"
        }
        shown = "".join(p.read_text(encoding="utf-8-sig") for p in (folder / name).iterdir())
        assert not re.search(r"\b(B0|F1|T-1|T-2|BriefReady|baseline|partial|suggested)\b", shown)
        assert "C01" in shown
    assert (folder / "private" / "key.json").exists()
    with pytest.raises(SystemExit):
        command(monkeypatch, "sheets", "r")  # Never overwrites a reviewer's work.


def test_assignment_is_random_and_does_not_come_from_the_settings():
    assert "shuffle_seed" not in CONFIG
    failed = {"state": "failed", "output": {"error": "X"}}
    cases = {f"T-{n}": CASE for n in range(40)}
    results = {(i, s): failed | {"system": s} for i in cases for s in report.SYSTEMS}
    orders = {tuple(report.make_sheet(cases, results)[1]["cases"].values()) for _ in range(5)}
    assert len(orders) == 5


def test_nothing_is_shown_before_both_reviews_are_complete_and_attributed(
    folder, monkeypatch, capsys
):
    command(monkeypatch, "sheets", "r")
    capsys.readouterr()

    def refused(message):
        with pytest.raises(SystemExit) as stopped:
            command(monkeypatch, "score", "r")
        assert message in str(stopped.value)
        assert capsys.readouterr().out == "" and not (folder / "report.md").exists()

    refused("still empty")
    fill(folder, "all", right, "", "Claude")
    refused("Type: Human")
    fill(folder, "all", right, "AI", "")
    refused("name the reviewer")
    fill(folder, "all", right, "AI", "Claude")
    refused("review-spot-check")
    fill(folder, "spot", right, "AI", "Claude")
    refused("must be done by a person")
    fill(folder, "spot", right, "Human", "The owner")
    command(monkeypatch, "score", "r")
    text = (folder / "report.md").read_text(encoding="utf-8")
    assert "AI-reviewed, all 2 cases" in text and "not human validation" in text
    assert "does not make the review independent" in text
    assert "## Human-reviewed spot-check: T-2" in text
    assert "| Identical | " in text and "| Different | 0 |" in text


def test_disagreements_are_counted_and_listed(folder, monkeypatch):
    command(monkeypatch, "sheets", "r")
    fill(folder, "all", right, "AI")
    # The person rejects the questions, and accepts the shop for another reason.
    n = fill(folder, "spot", lambda row: "no" if row["type"] == "question" else
             "valid" if row["status"] == "confirmed" else "M1", "Human")
    command(monkeypatch, "score", "r")
    text = (folder / "report.md").read_text(encoding="utf-8")
    assert n == 6
    assert "| Given by both reviewers | 6 |" in text and "| Identical | 2 |" in text
    assert "for different reasons | 2 |" in text and "the other rejects it | 2 |" in text
    assert "question: When is the launch? | M1 | no |" in text


def test_a_full_human_review_needs_no_spot_check(folder, monkeypatch):
    command(monkeypatch, "sheets", "r")
    fill(folder, "all", right, "human", "The owner")
    command(monkeypatch, "score", "r")
    text = (folder / "report.md").read_text(encoding="utf-8")
    assert "Human-reviewed, all 2 cases" in text and "AI-reviewed" not in text


def test_giving_up_on_the_review_is_stated_and_remembered(folder, monkeypatch):
    command(monkeypatch, "sheets", "r")
    command(monkeypatch, "score", "r", "--unreviewed", "No time left.")
    assert "**Not reviewed.** No time left." in (folder / "report.md").read_text(encoding="utf-8")
    fill(folder, "all", right, "Human")
    command(monkeypatch, "score", "r")
    assert "shown before these verdicts" in (folder / "report.md").read_text(encoding="utf-8")


def test_moved_rows_are_refused(folder, monkeypatch):
    command(monkeypatch, "sheets", "r")
    path = folder / "review-all" / "sheet.csv"
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    path.write_text("\n".join([lines[0], *reversed(lines[1:])]), encoding="utf-8-sig")
    with pytest.raises(ValueError, match="moved"):
        report.read_sheet(folder, "all", CASES)


def test_verdicts():
    row = {"row": 1}
    assert report.read_verdict(row | {"verdict": "g2, M1"}, CASE) == Judgement({"G2", "M1"})
    assert report.read_verdict(row | {"verdict": "valid"}, CASE) == Judgement(valid=True)
    assert report.read_verdict(row | {"verdict": "No"}, CASE) == Judgement()
    for wrong in ("", "G99", "maybe", "ok"):
        with pytest.raises(ValueError):
            report.read_verdict(row | {"verdict": wrong}, CASE)


def test_reviewer_can_accept_a_correct_record_that_is_not_annotated():
    output = Output("complete", [rec("confirmed", "required", "A forum", "need a shop")])
    n = count(CASE, output, [Judgement(valid=True)], [])
    assert (n["confirmed_right"], n["confirmed_unsupported"]) == (1, 0)


def test_report_shows_failures_reasons_modality_and_every_metric(folder):
    meta, cases, results = report.load_run(folder)
    results["T-1", "F1"] = {
        "system": "F1", "state": "failed", "attempts": 1, "seconds": None,
        "output": {"error": "RUN_INTERRUPTED"},
    }
    history = [{"event": "continued", "at": "noon", "reason": "power cut"}]
    text, scores = report.report(meta, cases, results, None, None, "", history)
    assert "| RUN_INTERRUPTED | 0 | 1 |" in text and "failed (RUN_INTERRUPTED)" in text
    assert "| Failed: returned nothing | 0% (0/2) | 50% (1/2) |" in text
    assert "power cut" in text and "not an evaluation result" in text.replace("\n", " ")
    assert "**Not reviewed.**" in text and scores["main_reviewer"] is None
    assert "has fewer records that could be wrong" in text
    assert "| B0 | required | excluded | conditional | optional | undetermined |" in text
    assert "| required | 2 | 0 | 0 | 0 | 0 |" in text
    assert "| Records removed by the review as unsupported | no such check | 0 |" in text
    for name in [*SEMANTIC, *MECHANICAL, *COMPLETION]:
        assert f"| {name} |" in text


def test_a_missing_result_stops_the_report(folder):
    (folder / "private" / "raw" / "T-2.F1.json").unlink()
    with pytest.raises(SystemExit):
        report.load_run(folder)
