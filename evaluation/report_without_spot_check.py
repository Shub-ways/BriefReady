"""Writes the report of an AI-reviewed run whose human spot-check is not done. Offline.

    python -m evaluation.report_without_spot_check NAME "REASON"

This departs from PROTOCOL.md, which shows no results before the spot-check. The project owner
decided it before the reserved run. The scoring is the frozen code in report.py and score.py,
unchanged. The journal records it, so a report with a later spot-check says it was not blind.
"""

import json
import sys

from evaluation.dataset import HERE, changes_since_freeze
from evaluation.report import load_run, read_sheet, report
from evaluation.run import Journal

NOTE = """\
> **AI-reviewed. The human spot-check is not completed.** The protocol asks for one on four
> cases before any result is shown. The project owner decided before the run not to wait for it:
> {reason} A spot-check done after this report would not be blind to it.
"""


def main() -> None:
    if len(sys.argv) != 3 or not sys.argv[2].strip():
        sys.exit(__doc__)
    folder = HERE / "results" / sys.argv[1]
    if changes_since_freeze():
        sys.exit("The frozen files have changed.")
    meta, cases, results = load_run(folder)
    judged = read_sheet(folder, "all", cases)
    journal = Journal(folder / "private")
    journal.add("unreviewed", reason=f"No human spot-check yet. {sys.argv[2]}")
    text, scores = report(meta, cases, results, judged, None, "", journal.read())
    title, rest = text.split("\n", 1)
    text = f"{title}\n\n{NOTE.format(reason=sys.argv[2])}{rest}"
    (folder / "report.md").write_text(text, encoding="utf-8", newline="\n")
    (folder / "scores.json").write_text(
        json.dumps(scores, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    print(text)


if __name__ == "__main__":
    main()
