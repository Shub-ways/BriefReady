"""Makes the review sheets and the report. Offline: makes no AI calls.

    python -m evaluation.report sheets NAME    write the blind review sheets
    python -m evaluation.report score NAME     write report.md and scores.json
    python -m evaluation.report score NAME --unreviewed "REASON"    give up on the review

Nothing about the results is shown before every verdict is recorded.
"""

import csv
import json
import re
import secrets
import statistics
import sys
from collections import Counter
from pathlib import Path

from evaluation.dataset import CONFIG, HERE, load_cases
from evaluation.run import Journal
from evaluation.score import (
    COMPLETION,
    MECHANICAL,
    PARTIAL_REASONS,
    SEMANTIC,
    Judgement,
    automatic,
    count,
    count_mechanical,
    difference_interval,
    ratio,
    read_output,
)

SYSTEMS = ("B0", "F1")
COLUMNS = [
    "row", "case", "output", "type", "status", "modality", "text", "quotes", "verdict", "note",
]
MODALITIES = ("required", "excluded", "conditional", "optional", "undetermined")
SHEETS = {"all": "review-all", "spot": "review-spot-check"}
REVIEWER_FORM = """\
Type:
Reviewer:

(Type is Human or AI. Reviewer is a name, a role, or the AI model.)
"""
GUIDE = """\
# Requests and annotations for review

Fill in `verdict` for every row of `sheet.csv`, then `reviewer.txt`. Until then, open nothing
outside this folder, above all not the folder named private.

| Verdict | Meaning |
| --- | --- |
| `G2` or `G2 M1` | The row says the same as these annotated items |
| `valid` | It is right and relevant, but not annotated |
| `no` | It is wrong: unsupported, already answered, irrelevant or generic |

- Judge what the text says. Do not judge its status or modality: code compares those.
- "Confirmed" and "unclear" rows: `G` items, unclear ones included. If the row claims more than
  the client said, use `no`.
- "Missing" rows and questions: `M` items, or a `G` item that is unclear.
- An exact quote does not make a claim right.
"""


def load_run(folder: Path) -> tuple[dict, dict[str, dict], dict]:
    meta = json.loads((folder / "run.json").read_text(encoding="utf-8"))
    cases = {c["id"]: c for c in load_cases(meta["split"]) if c["id"] in meta["case_ids"]}
    results = {}
    for id_ in cases:
        for system in SYSTEMS:
            path = folder / "private" / "raw" / f"{id_}.{system}.json"
            if not path.exists():
                sys.exit("Some analyses have no result. Finish the run first.")
            results[id_, system] = json.loads(path.read_text(encoding="utf-8"))
    return meta, cases, results


# --- Blind sheets --------------------------------------------------------------------


def make_sheet(cases: dict[str, dict], results: dict) -> tuple[list[dict], dict]:
    """The rows, and the key that says where each one comes from.

    The order of cases, of the two outputs and of the questions is drawn from the operating
    system's secure random source, so it cannot be worked out from the code.
    """
    draw = secrets.SystemRandom()
    rows, key = [], {"cases": {}, "rows": []}
    for number, id_ in enumerate(draw.sample(list(cases), len(cases)), start=1):
        neutral = f"C{number:02}"
        key["cases"][neutral] = id_
        for label, system in zip("XY", draw.sample(SYSTEMS, 2), strict=True):
            output = read_output(results[id_, system])
            # F1 sorts its questions by urgency and B0 does not, so their order is not kept.
            questions = draw.sample(range(len(output.questions)), len(output.questions))
            entries = [("record", i) for i in range(len(output.records))]
            entries += [("question", i) for i in questions]
            for kind, index in entries:
                row = dict.fromkeys(COLUMNS, "") | {
                    "row": len(rows) + 1, "case": neutral, "output": label, "type": kind,
                }
                if kind == "question":
                    row["text"] = output.questions[index]
                else:
                    record = output.records[index]
                    row |= {
                        "status": record.status, "text": record.claim,
                        "modality": "" if record.status == "missing" else record.modality,
                        "quotes": " | ".join(record.quotes),
                    }
                rows.append(row)
                key["rows"].append([id_, system, kind, index, neutral, label])
    return rows, key


def requests(cases: dict[str, dict], neutral_ids: dict[str, str]) -> str:
    """What the reviewer reads, with neutral case identifiers."""
    lines = [GUIDE]
    for neutral, id_ in neutral_ids.items():
        case = cases[id_]
        lines += [f"## {neutral}", "", "```text", case["text"], "```", "",
                  "| Item | Expected | Meaning |", "| --- | --- | --- |"]
        for item in case["stated"]:
            expected = " or ".join([item["modality"] or "unclear", *item.get("also_accept", [])])
            if item["kind"] == "fact":
                expected = "fact"
            expected += "".join(f", contradicts {other}" for other in item["conflicts_with"])
            lines.append(f"| {item['id']} | {expected} | {item['claim']} |")
        lines += [f"| {item['id']} | missing | {item['topic']} |" for item in case["missing"]]
        lines.append("")
    return "\n".join(lines)


def write_sheets(folder: Path, meta: dict, cases: dict, results: dict) -> dict[str, int]:
    key_file = folder / "private" / "key.json"
    if key_file.exists():
        sys.exit("The sheets exist already and may hold a reviewer's work.")
    groups = {"all": cases}
    if meta["spot_check"]:
        groups["spot"] = {id_: cases[id_] for id_ in meta["spot_check"]}
    keys, sizes = {}, {}
    for group, chosen in groups.items():
        rows, keys[group] = make_sheet(chosen, results)
        target = folder / SHEETS[group]
        target.mkdir()
        with (target / "sheet.csv").open("w", encoding="utf-8-sig", newline="") as file:
            writer = csv.DictWriter(file, COLUMNS)
            writer.writeheader()
            writer.writerows(rows)
        for name, text in (
            ("requests.md", requests(chosen, keys[group]["cases"])),
            ("reviewer.txt", REVIEWER_FORM),
        ):
            (target / name).write_text(text, encoding="utf-8", newline="\n")
        sizes[SHEETS[group]] = len(rows)
    with key_file.open("x", encoding="utf-8", newline="\n") as file:
        file.write(json.dumps(keys, indent=1) + "\n")
    return sizes


# --- Reading the verdicts ----------------------------------------------------------------


def read_verdict(row: dict, case: dict) -> Judgement:
    """no = wrong; valid = right but not annotated; or the ids of annotated items."""
    verdict = row["verdict"].strip()
    if verdict.casefold() == "no":
        return Judgement()
    if verdict.casefold() == "valid":
        return Judgement(valid=True)
    ids = set(verdict.upper().replace(",", " ").split())
    known = {item["id"] for item in case["stated"] + case["missing"]}
    if not ids or ids - known:
        raise ValueError(f"Row {row['row']}: verdict {row['verdict']!r} is empty or unknown")
    return Judgement(ids)


def read_reviewer(path: Path) -> tuple[str, str]:
    """The declared type, Human or AI, and who it was. Both are required."""
    text = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    type_ = re.search(r"^Type:[ \t]*(Human|AI)[ \t]*$", text, re.MULTILINE | re.IGNORECASE)
    name = re.search(r"^Reviewer:[ \t]*(\S.*)$", text, re.MULTILINE)
    if not type_ or not name:
        raise ValueError(f"{path.name} must say 'Type: Human' or 'Type: AI', and name the reviewer")
    return {"human": "Human", "ai": "AI"}[type_[1].casefold()], name[1].strip()


def read_sheet(folder: Path, group: str, cases: dict) -> tuple[dict, tuple[str, str]]:
    """Judgements by (case, system, kind, index)."""
    target = folder / SHEETS[group]
    keys = json.loads((folder / "private" / "key.json").read_text(encoding="utf-8"))
    with (target / "sheet.csv").open(encoding="utf-8-sig", newline="") as file:
        rows = list(csv.DictReader(file))
    entries = keys[group]["rows"]
    # A spreadsheet may rewrite cells such as "15 March", so only the identity is compared.
    identity = [(row["row"], row["case"], row["output"], row["type"]) for row in rows]
    if identity != [(str(n), e[4], e[5], e[2]) for n, e in enumerate(entries, start=1)]:
        raise ValueError(f"The rows of {SHEETS[group]} were moved, added or removed")
    blank = sum(not row["verdict"].strip() for row in rows)
    if blank:
        raise ValueError(f"{SHEETS[group]}: {blank} of {len(rows)} verdicts are still empty")
    judged = {
        tuple(entry[:4]): read_verdict(row, cases[entry[0]])
        for row, entry in zip(rows, entries, strict=True)
    }
    return judged, read_reviewer(target / "reviewer.txt")


def as_lists(judged: dict, id_: str, system: str, output) -> tuple[list, list]:
    return (
        [judged[id_, system, "record", i] for i in range(len(output.records))],
        [judged[id_, system, "question", i] for i in range(len(output.questions))],
    )


# --- The report ----------------------------------------------------------------------------


def table(metrics: dict, counts: dict[str, list[Counter]], interval: bool = False) -> list[str]:
    lines = ["| Metric | B0 | F1 |" + (" F1 minus B0, 95% interval |" if interval else "")]
    lines.append("| --- | --- | --- |" + (" --- |" if interval else ""))
    for name, metric in metrics.items():
        cells = []
        for system in SYSTEMS:
            total = sum(counts[system], Counter())
            value = ratio(total, metric)
            cells.append(
                "none to count" if value is None
                else f"{value:.0%} ({total[metric[0]]}/{total[metric[1]]})"
            )
        if interval:
            bounds = difference_interval(counts["B0"], counts["F1"], metric)
            cells.append(
                "-" if bounds is None
                else f"{bounds[0] * 100:+.0f} to {bounds[1] * 100:+.0f} points"
            )
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    return lines


def confusion(counts: dict[str, list[Counter]]) -> list[str]:
    """What the client said against what the system said, for each system."""
    lines = ["Confirmed records that match a clearly stated requirement. Rows: the annotation. "
             "Columns: what the system said.", ""]
    for system in SYSTEMS:
        total = sum(counts[system], Counter())
        found = {tuple(k[9:].split(">")): n for k, n in total.items() if k.startswith("modality:")}
        others = sorted({expected for expected, _ in found} - set(MODALITIES))
        lines += [f"| {system} | " + " | ".join(MODALITIES) + " |", "| --- |" + " --- |" * 5]
        lines += [
            f"| {expected} | " + " | ".join(str(found.get((expected, m), 0)) for m in MODALITIES)
            + " |" for expected in (*MODALITIES[:4], *others)
        ]
        lines.append("")
    return lines


def states(counts: dict[str, list[Counter]]) -> list[str]:
    total = {s: sum(counts[s], Counter()) for s in SYSTEMS}
    lines = ["## Completion", "", "The same definition for both systems:", "",
             *table(COMPLETION, counts), ""]
    errors = sorted({k for s in SYSTEMS for k in total[s] if k.startswith("error:")})
    lines += ["| Failure | B0 | F1 |", "| --- | --- | --- |"]
    lines += [f"| {k[6:]} | {total['B0'][k]} | {total['F1'][k]} |" for k in errors]
    lines += [] if errors else ["| None | 0 | 0 |"]
    lines += ["", "**\"Partial\" means something different for each system, so it is not a "
              "comparison.** F1 is also partial when its checks do their work and remove "
              "something. B0 has no such checks. One case can have several reasons.", "",
              "| Cases | B0 | F1 |", "| --- | --- | --- |"]
    for state in ("complete", "partial"):
        cells = [str(total[s][f"state_{state}"]) for s in SYSTEMS]
        lines.append(f"| {state.capitalize()}, by its own definition | " + " | ".join(cells) + " |")
    for reason, (words, both) in PARTIAL_REASONS.items():
        cell = total["B0"][f"partial:{reason}"] if both else "no such check"
        lines.append(f"| {words} | {cell} | {total['F1'][f'partial:{reason}']} |")
    return [*lines, ""]


PRECISION_NOTE = (
    "Precision and the error rates only see what a system returned. A system that fails, or "
    "confirms little, has fewer records that could be wrong, so these can look better without "
    "the system being better. Read them together with recall and the failures above."
)
REVIEW_LIMITS = (
    "The sheet hid the system names. That does not make the review independent: {who} "
    "Differences between the outputs, such as inexact quotes or a result with nothing "
    "confirmed, can also reveal the system."
)


def agreement(main: dict, spot: dict, results: dict) -> list[str]:
    same = sum(main[k] == spot[k] for k in spot)
    accepted = {k: (bool(main[k].ids) or main[k].valid, bool(spot[k].ids) or spot[k].valid)
                for k in spot}
    outcome = sum(a == b for a, b in accepted.values())
    lines = [
        "| | Verdicts |", "| --- | --- |",
        f"| Given by both reviewers | {len(spot)} |",
        f"| Identical | {same} |",
        f"| Different | {len(spot) - same} |",
        f"| Of those, both accept the row but for different reasons | {outcome - same} |",
        f"| Of those, one accepts the row and the other rejects it | {len(spot) - outcome} |", "",
    ]
    if same == len(spot):
        return lines
    lines += ["| Case | System | Row | AI | Human |", "| --- | --- | --- | --- | --- |"]
    for (id_, system, kind, index), verdict in sorted(spot.items()):
        other = main[id_, system, kind, index]
        if other == verdict:
            continue
        output = read_output(results[id_, system])
        text = output.questions[index] if kind == "question" else output.records[index].claim
        said = [" ".join(sorted(v.ids)) or ("valid" if v.valid else "no") for v in (other, verdict)]
        shown = text.replace("|", "\\|").replace("\n", " ")
        lines.append(f"| {id_} | {system} | {kind}: {shown} | {said[0]} | {said[1]} |")
    return [*lines, ""]


def report(
    meta: dict, cases: dict, results: dict, main: tuple | None, spot: tuple | None,
    unreviewed: str = "", history: list[dict] = (),
) -> tuple[str, dict]:
    mechanical, auto, reviewed, human = ({s: [] for s in SYSTEMS} for _ in range(4))
    for id_, case in cases.items():
        for system in SYSTEMS:
            result = results[id_, system]
            output = read_output(result)
            auto[system].append(count(case, output, *automatic(case, output)))
            plain = count_mechanical(case, result, output)
            plain["confirmed_records"] = auto[system][-1]["confirmed_records"]
            mechanical[system].append(plain)
            if main:
                judged = as_lists(main[0], id_, system, output)
                reviewed[system].append(count(case, output, *judged))
            if spot and id_ in meta["spot_check"]:
                judged = as_lists(spot[0], id_, system, output)
                human[system].append(count(case, output, *judged))

    lines = [f"# Evaluation report: {len(cases)} {meta['split']} cases", "",
             f"Run `{meta['run_id']}`, started {meta['started']}, "
             f"commit `{meta['commit'][:12]}`.", ""]
    if meta["split"] != "reserved":
        lines += ["**Development cases, used to build the product or test these tools. This is "
                  "not an evaluation result.**", ""]
    if meta["changed_since_freeze"] or meta["not_committed"]:
        lines += ["**Not run on a frozen and committed setup.**", ""]
    for event in history:
        if event["event"] == "continued":
            lines += [f"Interrupted and continued at {event['at']}: {event['reason']}", ""]
    lines += [
        "B0 is one AI call. F1 is BriefReady. Each case was run once per system, without "
        "retries. Failed cases are included. Definitions: [PROTOCOL.md](../../PROTOCOL.md).", "",
        *states(mechanical),
        "## Measured by code", "", *table(MECHANICAL, mechanical),
    ]
    timed = {s: [results[i, s]["seconds"] for i in cases] for s in SYSTEMS}
    timed = {s: [t for t in timed[s] if t is not None] for s in SYSTEMS}
    for name, pick in (("Median seconds", statistics.median), ("Longest, seconds", max)):
        cells = [f"{pick(timed[s]):.1f}" if timed[s] else "none" for s in SYSTEMS]
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    attempts = [sum(c["attempts"] for c in mechanical[s]) for s in SYSTEMS]
    lines += [f"| Generation attempts | {attempts[0]} | {attempts[1]} |", "",
              "F1 only returns quotes that code found in the request, so its exact quotes follow "
              "from its design. An exact quote does not show that the claim is right.", ""]
    if main:
        type_, name = main[1]
        who = ("the reviewer is an AI, and an AI also wrote the cases, the annotations and the "
               "prompt." if type_ == "AI"
               else "it is one person's judgement of annotations that they also approved.")
        lines += [f"## Judged by meaning: {type_}-reviewed, all {len(cases)} cases", "",
                  f"Reviewer: {name} ({type_}). {len(main[0])} verdicts.",
                  "**This is an AI's assessment, not human validation.**" if type_ == "AI" else "",
                  REVIEW_LIMITS.format(who=who), "", *table(SEMANTIC, reviewed, True), "",
                  PRECISION_NOTE, "", "### Modality", "", *confusion(reviewed)]
    else:
        lines += ["## Judged by meaning", "", f"**Not reviewed.** {unreviewed}", ""]
    if spot:
        lines += [f"## Human-reviewed spot-check: {', '.join(meta['spot_check'])}", "",
                  f"Reviewer: {spot[1][1]} (Human). {len(spot[0])} verdicts, given without seeing "
                  "the AI's. The cases were chosen before any output existed.", "",
                  *table(SEMANTIC, human), "", "### Agreement with the AI reviewer", "",
                  *agreement(main[0], spot[0], results),
                  "This covers the cases above only. It is not an accuracy figure, and it does "
                  "not show how often the reviewers would agree on the other cases.", ""]
    lines += [
        "## Matched automatically", "",
        "By quote position and key words, not by a person or an AI. It only approximates "
        "meaning: a correct record in unexpected words counts as wrong, for both systems.", "",
        *table(SEMANTIC, auto, True), "", PRECISION_NOTE, "", "### Modality", "", *confusion(auto),
        "## Every case", "", "| Case | B0 | F1 |", "| --- | --- | --- |",
    ]
    for id_ in cases:
        cells = []
        for system in SYSTEMS:
            result = results[id_, system]
            error, seconds = result["output"].get("error"), result["seconds"]
            cells.append(f"{result['state']}{f' ({error})' if error else ''}"
                         f"{'' if seconds is None else f', {seconds:.1f} s'}")
        lines.append(f"| {id_} | {cells[0]} | {cells[1]} |")
    scores = {
        "run_id": meta["run_id"], "main_reviewer": main and main[1],
        "spot_reviewer": spot and spot[1],
        "mechanical": mechanical, "automatic": auto, "reviewed": reviewed, "spot_check": human,
    }
    return "\n".join(lines) + "\n", scores


def reviews(folder: Path, meta: dict, cases: dict) -> tuple[tuple, tuple | None]:
    """The main review, and the human one that an AI review needs beside it."""
    main = read_sheet(folder, "all", cases)
    if main[1][0] == "Human" or not meta["spot_check"]:
        return main, None
    spot = read_sheet(folder, "spot", cases)
    if spot[1][0] != "Human":
        raise ValueError("The spot-check must be done by a person")
    return main, spot


def main() -> None:
    args = sys.argv[1:]
    if len(args) not in (2, 4) or args[0] not in ("sheets", "score") or (
        len(args) == 4 and (args[0] != "score" or args[2] != "--unreviewed" or not args[3].strip())
    ):
        sys.exit(__doc__)
    folder = HERE / "results" / args[1]
    meta, cases, results = load_run(folder)
    if args[0] == "sheets":
        for name, rows in write_sheets(folder, meta, cases, results).items():
            print(f"{folder / name}: {rows} rows")
        return
    journal = Journal(folder / "private")
    judged, unreviewed = (None, None), ""
    if len(args) == 4:
        unreviewed = args[3]
        journal.add("unreviewed", reason=unreviewed)
    else:
        try:
            judged = reviews(folder, meta, cases)
        except (ValueError, FileNotFoundError) as exc:
            sys.exit(f"No results are shown before the review is complete. {exc}")
        if any(event["event"] == "unreviewed" for event in journal.read()):
            meta["not_blind"] = True
    text, scores = report(meta, cases, results, *judged, unreviewed, journal.read())
    if meta.get("not_blind"):
        text += "\n**Results were shown before these verdicts were complete.**\n"
    (folder / "report.md").write_text(text, encoding="utf-8", newline="\n")
    (folder / "scores.json").write_text(
        json.dumps(scores, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    print(text)


if __name__ == "__main__":
    main()
