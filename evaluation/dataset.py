"""Loads and checks the cases, and fingerprints everything that can affect a result.

    python -m evaluation.dataset            check the cases and the manifest
    python -m evaluation.dataset --write    freeze: write a new manifest
    python -m evaluation.dataset --print reserved    list a split in a readable form
"""

import hashlib
import json
import re
import sys
from importlib.metadata import version

from app.ai_schemas import EXTRACTION_SCHEMA, REVIEW_SCHEMA
from app.config import Settings
from app.contracts import MAX_ORIGINAL_TEXT_LENGTH
from app.prompts import EXTRACTION_SYSTEM, REVIEW_SYSTEM

from evaluation import ROOT
from evaluation.baseline import BASELINE_SYSTEM

HERE = ROOT / "evaluation"
CONFIG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
MANIFEST = HERE / "manifest.json"
SPLITS = tuple(CONFIG["splits"])
MODALITIES = {"required", "excluded", "conditional", "optional"}
FILES = [
    *sorted(f"backend/app/{path.name}" for path in (ROOT / "backend/app").glob("*.py")),
    "backend/requirements.txt",
    *(f"evaluation/{name}" for name in (
        "PROTOCOL.md", "config.json", "__init__.py", "baseline.py", "dataset.py", "run.py",
        "score.py", "report.py",
    )),
    *(f"evaluation/cases/{split}.json" for split in SPLITS),
]
# The only endings that match without being written in a pattern.
_ENDINGS = r"(?:['’]s|s|es|d|ed|ings?)?"


def load_cases(split: str) -> list[dict]:
    return json.loads((HERE / "cases" / f"{split}.json").read_text(encoding="utf-8"))["cases"]


def has_term(term: str, text: str) -> bool:
    """Whether a pattern occurs in the text as whole words. "log" does not match "logo".

    Regular endings are allowed: "sign" matches "signs" and "signing". Any other word form must
    be written in the pattern. There, "\\w*" marks a deliberate stem, such as "suppl\\w*".
    """
    return re.search(rf"(?<!\w)(?:{term}){_ENDINGS}(?!\w)", text.casefold()) is not None


def accepted(item: dict) -> set[str]:
    """The modalities that count as correct for a clearly stated item."""
    return {item["modality"], *item.get("also_accept", [])}


def problems(cases: list[dict]) -> list[str]:
    """Mistakes in the annotations that a program can find."""
    found = []
    for case in cases:
        text, say = case["text"], lambda message, id_=case["id"]: found.append(f"{id_}: {message}")
        if not 0 < len(text) <= MAX_ORIGINAL_TEXT_LENGTH:
            say("bad text length")
        ids = [item["id"] for item in case["stated"] + case["missing"]]
        if len(set(ids)) != len(ids):
            say("repeated annotation id")
        for item in case["stated"]:
            if item["status"] not in ("confirmed", "unclear") or item["kind"] not in (
                "requirement", "fact",
            ):
                say(f"{item['id']}: bad status or kind")
            if (item["status"] == "confirmed") != (item["modality"] in MODALITIES):
                say(f"{item['id']}: only confirmed items have a modality")
            if not set(item.get("also_accept", [])) <= MODALITIES - {item["modality"]}:
                say(f"{item['id']}: bad accepted modality")
            if text.count(item["span"]) != 1:
                say(f"{item['id']}: the span must occur exactly once")
            for other in item["conflicts_with"]:
                match = next((i for i in case["stated"] if i["id"] == other), None)
                if match is None or item["id"] not in match["conflicts_with"]:
                    say(f"{item['id']}: a conflict must be listed on both sides")
        for item in case["stated"] + case["missing"]:
            if not item["terms"]:
                say(f"{item['id']}: no terms")
            if any(re.search(r"\.\*(?!\\b)", term) for term in item["terms"]):
                say(f"{item['id']}: the word after .* needs a boundary")
            # The annotator's own wording must match its own terms.
            wording = item.get("claim") or item["topic"]
            if not all(has_term(term, wording) for term in item["terms"]):
                say(f"{item['id']}: terms do not match the annotation's own wording")
    return found


def listing(cases: list[dict]) -> str:
    lines = []
    for case in cases:
        lines += [f"## {case['id']} ({', '.join(case['tags'])})", "", case["text"], ""]
        for item in case["stated"]:
            label = " or ".join([item["modality"] or "unclear", *item.get("also_accept", [])])
            extra = ", main" if item["main"] else ", fact" if item["kind"] == "fact" else ""
            against = "".join(f" (contradicts {other})" for other in item["conflicts_with"])
            lines.append(f"- {item['id']} [{label}{extra}] {item['claim']}{against}")
        lines += [f"- {item['id']} [missing] {item['topic']}" for item in case["missing"]]
        if case["forbidden"]:
            lines.append(f"- Must not appear: {' or '.join(case['forbidden'])}")
        lines.append("")
    return "\n".join(lines)


def _sha(data: str) -> str:
    return hashlib.sha256(data.replace("\r\n", "\n").encode()).hexdigest()


def fingerprint() -> dict:
    return {
        "config": CONFIG,
        "prompts": {
            "f1_extraction": _sha(EXTRACTION_SYSTEM),
            "f1_review": _sha(REVIEW_SYSTEM),
            "b0": _sha(BASELINE_SYSTEM),
        },
        "schemas": {
            "extraction_and_b0": _sha(json.dumps(EXTRACTION_SCHEMA, sort_keys=True)),
            "review": _sha(json.dumps(REVIEW_SCHEMA, sort_keys=True)),
        },
        "packages": {name: version(name) for name in ("google-genai", "pydantic", "fastapi")},
        "case_ids": {split: [case["id"] for case in load_cases(split)] for split in SPLITS},
        "files": {name: _sha((ROOT / name).read_text(encoding="utf-8")) for name in FILES},
    }


def changes_since_freeze() -> list[str]:
    if not MANIFEST.exists():
        return ["there is no manifest"]
    frozen, now = json.loads(MANIFEST.read_text(encoding="utf-8")), fingerprint()
    return [
        f"{section}.{key}"
        for section in sorted(now.keys() | frozen.keys())
        for key in sorted(now.get(section, {}).keys() | frozen.get(section, {}).keys())
        if frozen.get(section, {}).get(key) != now.get(section, {}).get(key)
    ]


def manifest_sha() -> str:
    return _sha(MANIFEST.read_text(encoding="utf-8"))


def setting_problems() -> list[str]:
    """The evaluation must use the product's own default model and timeout."""
    return [
        f"config.json and the product disagree on {ours}"
        for ours, theirs in (
            ("model", "gemini_model"), ("provider_timeout_seconds", "provider_timeout_seconds"),
        )
        if CONFIG[ours] != Settings.model_fields[theirs].default
    ]


def main() -> None:
    if "--print" in sys.argv:
        sys.stdout.reconfigure(encoding="utf-8")
        print(listing(load_cases(sys.argv[-1])))
        return
    found = setting_problems()
    for split, expected in CONFIG["splits"].items():
        cases = load_cases(split)
        found += problems(cases)
        if len(cases) != expected:
            found.append(f"{split}: {len(cases)} cases, expected {expected}")
    texts = [case["text"] for split in SPLITS for case in load_cases(split)]
    if len(set(texts)) != len(texts):
        found.append("the same request is used twice")
    if "--write" in sys.argv and not found:
        MANIFEST.write_text(
            json.dumps(fingerprint(), indent=2) + "\n", encoding="utf-8", newline="\n"
        )
    found += changes_since_freeze()
    print("\n".join(found) or "Cases are valid and nothing changed since the freeze.")
    sys.exit(bool(found))


if __name__ == "__main__":
    main()
