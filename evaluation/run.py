"""Runs both systems with the real Gemini API. Uses quota.

    python -m evaluation.run rehearsal --owner-approved
    python -m evaluation.run reserved --owner-approved
    python -m evaluation.run development --name NAME [--cases DEV-01 DEV-02]

Each case is run once per system, with no retries. After an interruption, add
--continue RUN_ID --reason "why it stopped": only analyses that never began are run.
"""

import argparse
import asyncio
import contextlib
import io
import json
import logging
import subprocess
import sys
import time
import traceback
import uuid
from collections import deque
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path

import httpx2
from app.config import Settings
from app.errors import ServiceError
from app.main import create_app
from app.provider import AIProvider, GeminiProvider

from evaluation import ROOT
from evaluation.baseline import run_baseline
from evaluation.dataset import (
    CONFIG,
    FILES,
    HERE,
    MANIFEST,
    changes_since_freeze,
    load_cases,
    manifest_sha,
    problems,
    setting_problems,
)

ATTEMPTS = {"B0": 1, "F1": 2}
# Every later case would fail in the same way, so the run stops. The result still counts.
STOP_ON = {"PROVIDER_RATE_LIMITED", "PROVIDER_NOT_CONFIGURED"}
# An outage says nothing about either system, so the run pauses after this many failed analyses
# in a row, whichever system they belong to.
UNAVAILABLE, PAUSE_AFTER = "PROVIDER_UNAVAILABLE", 2
RESULTS = HERE / "results"


class Refused(Exception):
    """The run may not start. Nothing has been sent to the provider."""


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.strip()


# --- Running one analysis --------------------------------------------------------


class Recorder:
    """Passes calls through unchanged, and keeps the raw output and time of each one."""

    def __init__(
        self, provider: AIProvider, starts: deque[float], note: Callable[..., None]
    ) -> None:
        self.provider, self.starts, self.note, self.calls = provider, starts, note, []

    async def generate_json(self, **kwargs) -> str:
        call = {"output": None, "error": None}
        self.calls.append(call)
        self.note("call")
        started = time.monotonic()
        self.starts.append(started)
        try:
            call["output"] = await self.provider.generate_json(**kwargs)
            return call["output"]
        except ServiceError as exc:
            call["error"] = exc.code.value
            self.note("call_failed", category=exc.code.value)
            raise
        finally:
            call["seconds"] = round(time.monotonic() - started, 3)


async def run_f1(text: str, provider: AIProvider) -> dict:
    """The production application, through its real HTTP route."""
    # Only the limits differ from the defaults: the runner itself keeps within the quota.
    settings = Settings(
        _env_file=None, generations_per_minute=1000, generations_per_day=10_000,
        client_analyses_per_hour=1000, client_analyses_per_day=1000,
    )
    transport = httpx2.ASGITransport(app=create_app(settings, provider))
    async with httpx2.AsyncClient(transport=transport, base_url="http://f1", timeout=None) as http:
        response = await http.post("/api/analyze", json={"original_text": text})
    body = response.json()
    return body if response.status_code == 200 else {"error": body["error"]["code"]}


async def run_b0(text: str, provider: AIProvider) -> dict:
    try:
        return await run_baseline(text, provider)
    except ServiceError as exc:
        return {"error": exc.code.value}


async def run_case(case: dict, system: str, recorder: Recorder) -> dict:
    at, started = _now(), time.monotonic()
    output = await {"B0": run_b0, "F1": run_f1}[system](case["text"], recorder)
    return {
        "case": case["id"], "system": system, "at": at,
        "seconds": round(time.monotonic() - started, 3),
        "attempts": len(recorder.calls),
        "state": "failed" if "error" in output else output["state"],
        "output": output, "calls": recorder.calls,
    }


async def pace(starts: deque[float], needed: int) -> None:
    """Waits before an analysis, never inside one, so waiting does not count as latency."""
    while True:
        now = time.monotonic()
        while starts and starts[0] <= now - 60:
            starts.popleft()
        if len(starts) + needed <= CONFIG["generations_per_minute"]:
            return
        await asyncio.sleep(starts[0] + 60 - now + 0.05)


# --- Running a split ---------------------------------------------------------------


class Journal:
    """An append-only list of what happened. It is written before each step, not after."""

    def __init__(self, folder: Path) -> None:
        self.path = folder / "journal.jsonl"

    def add(self, event: str, **details) -> None:
        with self.path.open("a", encoding="utf-8", newline="\n") as file:
            line = {"at": _now(), "event": event, **details}
            file.write(json.dumps(line, ensure_ascii=False) + "\n")

    def read(self) -> list[dict]:
        if not self.path.exists():
            return []
        return [json.loads(line) for line in self.path.read_text(encoding="utf-8").splitlines()]


class _PrivateLog(logging.Handler):
    """Log lines go to the journal. Only the product's own provider messages are kept in full:
    they hold a status code or an exception type, and never a request or a response."""

    def __init__(self, journal: Journal) -> None:
        super().__init__()
        self.journal = journal

    def emit(self, record: logging.LogRecord) -> None:
        safe = record.name == "uvicorn.error" and str(record.msg).startswith("Gemini ")
        self.journal.add(
            "log", logger=record.name, level=record.levelname,
            message=record.getMessage() if safe else "not kept",
        )


@contextlib.contextmanager
def private(journal: Journal) -> Iterator[None]:
    """Shows nothing while analyses run.

    The order of the systems is known, so an error message, or even a line for each finished
    analysis, would tell someone at the screen which system had just failed or was slow.
    """
    named = [x for x in logging.root.manager.loggerDict.values() if isinstance(x, logging.Logger)]
    loggers = [logging.root, *named]
    handlers = [logger.handlers for logger in loggers]
    shown = io.StringIO()
    for logger in loggers:
        logger.handlers = []
    logging.root.handlers = [_PrivateLog(journal)]
    try:
        with contextlib.redirect_stdout(shown), contextlib.redirect_stderr(shown):
            yield
    except BaseException as exc:
        # The type and place are enough to find the fault. The message could quote a request.
        frames = traceback.extract_tb(exc.__traceback__)
        places = [f"{Path(frame.filename).name}:{frame.lineno}" for frame in frames]
        journal.add("crashed", type=type(exc).__name__, places=places)
        raise
    finally:
        for logger, before in zip(loggers, handlers, strict=True):
            logger.handlers = before
        if shown.getvalue():
            journal.add("console_output_hidden", characters=len(shown.getvalue()))


def _save(path: Path, result: dict) -> None:
    """Never replaces a result, and never leaves half of one under its final name."""
    part = path.with_suffix(".part")
    part.write_text(
        json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    if path.exists():
        raise FileExistsError(path)
    part.rename(path)


async def run(cases: list[dict], folder: Path, provider: AIProvider) -> str | None:
    """Returns the error that stopped the run, or None if every case has a result."""
    (folder / "private" / "raw").mkdir(parents=True, exist_ok=True)
    journal = Journal(folder / "private")
    with private(journal):
        return await _run(cases, folder / "private" / "raw", journal, provider)


async def _run(
    cases: list[dict], raw: Path, journal: Journal, provider: AIProvider
) -> str | None:
    before = journal.read()
    starts: deque[float] = deque()
    unavailable = 0
    last = len(cases) * len(ATTEMPTS)
    done = 0
    for number, case in enumerate(cases):
        # The systems take turns going first, so neither always gets the better moment.
        for system in ("B0", "F1") if number % 2 == 0 else ("F1", "B0"):
            path = raw / f"{case['id']}.{system}.json"
            which = {"case": case["id"], "system": system}
            done += 1
            if path.exists():
                continue
            events = [e["event"] for e in before if which.items() <= e.items()]
            if "begun" in events:
                # It was cut off. Running it again would be a second chance, so it has failed.
                _save(path, which | {
                    "at": None, "seconds": None, "attempts": events.count("call"),
                    "state": "failed", "output": {"error": "RUN_INTERRUPTED"}, "calls": [],
                })
                journal.add("interrupted", **which)
                continue
            await pace(starts, ATTEMPTS[system])
            journal.add("begun", **which)
            recorder = Recorder(
                provider, starts, lambda event, w=which, **more: journal.add(event, **w, **more)
            )
            result = await run_case(case, system, recorder)
            _save(path, result)
            error = result["output"].get("error")
            journal.add("finished", **which, state=result["state"], error=error)
            unavailable = unavailable + 1 if error == UNAVAILABLE else 0
            if unavailable == PAUSE_AFTER and done < last:
                journal.add("paused", category=UNAVAILABLE, failed_in_a_row=unavailable)
                return UNAVAILABLE
            errors = {call["error"] for call in result["calls"]} & STOP_ON
            if errors:
                return errors.pop()
    return None


# --- Permission to run ---------------------------------------------------------------


def uncommitted() -> list[str]:
    """Files that can affect a result and differ from the last commit, or are not in it."""
    files = [*FILES, MANIFEST.relative_to(ROOT).as_posix()]
    tracked = set(_git("ls-files", "--", *files).splitlines())
    changed = _git("diff", "--name-only", "HEAD", "--", *files).splitlines()
    return sorted({*changed, *(name for name in files if name not in tracked)})


def earlier_reserved_run() -> str | None:
    """A reserved run in any folder, or one in Git's history whose folder is gone."""
    for path in sorted(RESULTS.glob("*/run.json")):
        if json.loads(path.read_text(encoding="utf-8"))["split"] == "reserved":
            return path.parent.name
    record = "evaluation/results/reserved/run.json"
    return "Git history" if _git("log", "--all", "--format=%h", "-1", "--", record) else None


def prepare(
    split: str, cases: list[dict], folder: Path, spot_check: list[str],
    continue_id: str | None, reason: str | None,
) -> dict:
    """Checks that the run is allowed, and records its identifier before any AI call."""
    changed, dirty = changes_since_freeze(), uncommitted()
    if found := problems(cases) + setting_problems():
        raise Refused("; ".join(found))
    if split == "reserved" and (changed or dirty):
        raise Refused(f"changed since the freeze: {changed}; not committed: {dirty}")
    record = folder / "run.json"
    if record.exists():
        meta = json.loads(record.read_text(encoding="utf-8"))
        if continue_id != meta["run_id"] or not (reason or "").strip():
            raise Refused(
                f"run {meta['run_id']} already exists here. It can only be continued, with "
                "--continue and that identifier, and --reason"
            )
        if meta["manifest_sha256"] != manifest_sha() or meta["changed_since_freeze"] != changed:
            raise Refused("the setup is not the one this run was started with")
        if meta["case_ids"] != [case["id"] for case in cases]:
            raise Refused("this run was started with other cases")
        if (folder / "private" / "key.json").exists():
            raise Refused("its review sheets exist already, so the run is closed")
        Journal(folder / "private").add(
            "continued", reason=reason.strip(), commit=_git("rev-parse", "HEAD")
        )
        return meta
    if continue_id:
        raise Refused("there is no run to continue")
    if split == "reserved" and (earlier := earlier_reserved_run()):
        raise Refused(f"the reserved cases have been run already: {earlier}")
    meta = {
        "run_id": str(uuid.uuid4()), "started": _now(), "split": split,
        "case_ids": [case["id"] for case in cases], "spot_check": spot_check,
        "commit": _git("rev-parse", "HEAD"), "not_committed": dirty,
        "changed_since_freeze": changed, "manifest_sha256": manifest_sha(),
        "manifest": json.loads(MANIFEST.read_text(encoding="utf-8")),
    }
    (folder / "private").mkdir(parents=True, exist_ok=True)
    with record.open("x", encoding="utf-8", newline="\n") as file:
        file.write(json.dumps(meta, indent=1) + "\n")
    Journal(folder / "private").add("started", run_id=meta["run_id"])
    return meta


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("which", choices=("rehearsal", "reserved", "development"))
    parser.add_argument("--name", help="development only: folder under evaluation/results")
    parser.add_argument("--cases", nargs="*", help="development only: run these cases")
    parser.add_argument("--owner-approved", action="store_true")
    parser.add_argument("--continue", dest="continue_id", metavar="RUN_ID")
    parser.add_argument("--reason", help="why the run stopped")
    args = parser.parse_args()

    free = args.which == "development"
    if free != bool(args.name) or (args.cases and not free):
        parser.error("--name and --cases belong to development runs, which need a --name")
    if args.name in ("reserved", "rehearsal"):
        parser.error("that name is taken")
    if not free and not args.owner_approved:
        parser.error("the project owner must approve this run")
    split = "reserved" if args.which == "reserved" else "development"
    chosen = args.cases if free else CONFIG[args.which].get("cases")
    cases = [case for case in load_cases(split) if not chosen or case["id"] in chosen]
    spot_check = [] if free else CONFIG[args.which]["spot_check"]

    settings = Settings()
    if settings.gemini_api_key is None:
        parser.error("GEMINI_API_KEY is not set")
    folder = RESULTS / (args.name or args.which)
    try:
        meta = prepare(split, cases, folder, spot_check, args.continue_id, args.reason)
    except Refused as exc:
        parser.error(str(exc))
    print(f"Run {meta['run_id']}, at most {sum(ATTEMPTS.values()) * len(cases)} AI calls")
    provider = GeminiProvider(
        settings.gemini_api_key.get_secret_value(),
        CONFIG["model"], CONFIG["provider_timeout_seconds"],
    )
    print("Running. Progress is not shown, because it could reveal which system failed.")
    try:
        stopped = asyncio.run(run(cases, folder, provider))
    except (Exception, KeyboardInterrupt):
        sys.exit("The run was cut off. The reason is in its private journal.")
    if stopped:
        print(f"Paused before every case had a result: {stopped}. To continue later, use "
              f'--continue {meta["run_id"]} --reason "..."')
    else:
        print("Every case has a result, which can be a failure.")


if __name__ == "__main__":
    main()
