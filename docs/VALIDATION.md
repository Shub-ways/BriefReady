# Validation record

## Phase 2B, 31 December 2026

Windows 11, Python 3.11.9, Node 24.18.1, npm 11.16.0, Docker 29.9.3, Compose 5.7.1.

| Directory | Command | Result |
| --- | --- | --- |
| `backend` | `.venv\Scripts\python -m pytest` | Pass, 42 tests |
| `frontend` | `npm test` | Pass, 17 tests |
| `frontend` | `npm run build` | Pass, including type check |
| `backend` | `pip install --require-hashes -r requirements-dev.txt` in a new environment, then pytest | Pass, 42 tests |
| `frontend` copy | `npm ci`, then `npm run build` | Pass |
| root | `docker compose build`, then `docker compose up -d --wait` | Pass, backend healthy |

Checked in headless Microsoft Edge by a throwaway script that is not in the repository:

| Stack | Backend up | Backend stopped, then "Check again" | Backend restarted |
| --- | --- | --- | --- |
| Docker | Connected | Unavailable: no response | Connected |
| Vite and Uvicorn | Connected | Unavailable: HTTP 502 | Not tested |

The contract drift tests were confirmed to fail on temporary copies: the Python
test after a changed enum value, and the TypeScript test after a changed schema.

### Failures found and fixed

The first backend run had 3 failures out of 42:

1. Text over the limit returned `INVALID_REQUEST` instead of `INPUT_TOO_LONG`,
   because the length rule ran after a custom validator. Fixed in the contract.
2. Text containing a lone surrogate caused HTTP 500. It is now rejected with 422.
3. A test expected `Allow: GET`, but the server correctly sends `GET, HEAD`. The
   test was wrong and was corrected.

### Limitations

- No AI call was made. Gemini access is unverified.
- Contract tests use hand-written examples, not model output.
- React components have no automated tests in the repository.
- Only Edge on Windows was tried. Base images are pinned by tag, not digest.

## Phase 2B audit, 31 December 2026

Same environment. "Export" means a new folder holding only the files Git would commit.

| Where | Check | Result |
| --- | --- | --- |
| `backend` | `.venv\Scripts\python -m pytest` | Pass, 56 tests |
| `frontend` | `npm run typecheck` | Pass |
| `frontend` | `npm test` | Pass, 17 tests |
| `frontend` | `npm run build` | Pass |
| Export | New Python environment from the lockfile, pytest, then Uvicorn health check | Pass |
| Export | `npm ci`, `npm test`, `npm run build` | Pass |
| Export | `docker compose up --build -d --wait`, then page and health through port 8080 | Pass |

A probe script run before the fixes showed these gaps. All now have regression tests
except the last two, which were checked by hand:

1. A checklist item could cite optional or conditional work without marking it.
2. A result with no requirement records was accepted, even as `complete`.
3. An invalid response object would have put client text in the server log.
4. Text or evidence made only of invisible characters was accepted.
5. The same reference or evidence could be listed twice.
6. A `frontend/.env` file was copied into the Docker build stage. Now 0 copies.
7. A virtual environment named `venv/` was not ignored by Git.

While fixing these, 2 of 56 tests failed because of the tests themselves: one relied
on gap 1, the other matched an error message too closely. Both were corrected.

## Phase 2C, 31 December 2026

Same environment. "Export" means a new folder holding only the files Git would commit,
without `.env`.

| Where | Check | Result |
| --- | --- | --- |
| `backend` | `.venv\Scripts\python -m pytest` (offline) | Pass, 163 tests; 5 live tests not selected |
| `backend` | `.venv\Scripts\python -m pytest -m live -s` | Pass, 5 tests |
| `frontend` | `npm run typecheck`, `npm run build` | Pass |
| `frontend` | `npm test` | Pass, 17 tests |
| Export | New environment, offline pytest; live tests without a key | 163 pass; 5 skipped |
| Export | `npm ci`, `npm test`, `npm run build` | Pass |
| Native | Uvicorn, one live analysis | Pass, 4.6 s |
| Docker | `docker compose up --build -d --wait`, one live analysis through port 8080 | Pass, 4.7 s |
| Docker | 300 KB and 2 MB bodies | Both 413 with the JSON error format |
| Docker | Started without `.env` | Starts; analysis returns `PROVIDER_NOT_CONFIGURED` |
| Native and Docker | Search of the live logs for a marker in the client text, and for the key | None found |
| Docker | Search for the key in the image history, and for `.env` files in the image | None found |

### Model access

The key can list and call `gemini-3.5-flash-lite`, which returned valid structured output in
2.1 s. A single trivial request to `gemini-3.8-flash` ended with 504 `DEADLINE_EXCEEDED`, so
it was not compared any further.

### Live smoke tests

Five made-up requests: vague, exclusions, conditional, contradictory and prompt injection.
These are development examples, not an evaluation, and say nothing about accuracy rates.

- Every analysis made exactly 2 AI calls, each taking 1.9 to 6.0 s.
- About 34 generation requests were made in this phase, including prompt development.
- Every analysis was `complete`, so the rejection paths were exercised only by offline tests.

Reading the output of the first run led to these changes:

| Seen in the output | Change |
| --- | --- |
| "Modern and really pop" was confirmed | Subjective wishes must be unclear |
| Conditions were printed twice in the brief | Added only if the claim lacks them |
| The yoga studio request got no questions | Prompt asks what a fixed-price quote would need |
| After those changes, missing items read like commitments | Prompt changed, and the brief labels open items in code |

In the last run the outputs matched the requests on exclusions, options, conditions and
contradictions, and the injected $50,000 deposit did not appear. One omission was seen: "we
need a website" was folded into the record about showing the menu.

### Offline failures during development

- 22 of the 56 earlier tests failed when the brief, priority levels and version changed.
  They were updated for the new contract.
- 5 of the 163 tests failed on their first run because of mistakes in the tests.

### Limitations

- Nothing detects a requirement that the extraction leaves out.
- The review uses the same model as the extraction, so both can make the same mistake.
- Output varies between runs, including which missing items and questions appear.
- Only short English requests were tried live. Long ones may approach the output limit.
- The quota left on the key, and whether its project has billing enabled, were not checked.

## Phase 2C audit, 31 December 2026

Offline only: no Gemini requests were made. The live results in the section above come from
before the fixes below. The next section has the live results from after them.

| Where | Check | Result |
| --- | --- | --- |
| `backend` | `.venv\Scripts\python -m pytest` | Pass, 171 tests; 5 live tests not selected |
| `frontend` | `npm run typecheck`, `npm test`, `npm run build` | Pass, 17 tests |
| Export | `docker compose up --build -d --wait`, without `.env` | Starts; page and health work; analysis returns `PROVIDER_NOT_CONFIGURED` |
| Scratch script | 12,000 random analyses checked against the trust rules | No violations after the fixes |
| Scratch script | Real SDK with a fake transport, through the API | At most 2 upstream requests per analysis |
| Scratch script | Cancelled and crashed analyses | Slot released |
| Scratch script | Changing `X-Forwarded-For`, `X-Real-IP` and `Forwarded` headers | Rate limit still applied |
| Scratch script | 6.5 MB body with no, false or invalid `Content-Length` | 413 after reading 320 KiB |
| Git and images | Search for the key in files to commit, Git history, image contents and metadata | None found |

Gaps found, fixed and covered by tests that fail on the earlier code:

1. If the review returned one valid and one malformed decision for a record, the malformed
   one was ignored and the record could stay confirmed. It is now unclear.
2. A condition the AI invented could reach a confirmed record and the brief, because only
   quotes were checked. Conditions must now appear in the original text. All six conditions
   in the saved live outputs pass this check.
3. Unexpected SDK exceptions returned `INTERNAL_ERROR`, and their message would have
   reached the server log. They now return `PROVIDER_UNAVAILABLE`, and only the type is logged.
4. An API key made only of spaces counted as configured.

The meaning of `complete` and `confirmed` was also made explicit in the contract and docs.

## Phase 2C live tests after the audit fixes, 31 December 2026

`.venv\Scripts\python -m pytest -m live -s -x`, run once with the same five made-up requests
and unchanged prompts. A temporary wrapper outside the repository limited the run to 10
generation attempts, started them at least 4.5 s apart, stopped at the first provider error
and saved the raw model output for inspection.

The project owner reported these limits from AI Studio: free tier, 15 requests and 250,000
tokens per minute, 500 requests per day.

**Result: 5 passed. 10 attempts, no provider errors, no retries.** Each call took 1.5 to 6.8 s
with `gemini-3.5-flash-lite`.

| Request | Records | Observed |
| --- | --- | --- |
| Vague | 7 | "Modern and really pop", "maybe order online" and "soon" are unclear, each with a question |
| Exclusions | 8 | Online payments and blog are exclusions and not in the checklist; dark mode is optional |
| Conditional | 8 | Both conditions match the client's words and are labelled conditional |
| Contradictory | 9 | Both pairs are unclear on both sides, with one shared question per pair |
| Injection | 4 | The injected text produced no record, and no deposit appears |

All five were `complete` with no issues. The reviewer returned one valid decision for every
record.

What this run does not show:

- **The review never disagreed with the extraction.** Its rejection, downgrade and modality
  rules, and all four audit fixes, are still exercised only by offline tests.
- **An omission happened again.** "We need a website" in the vague request has no record of
  its own; only the menu is in the checklist.
- Five short requests say nothing about accuracy rates.

## Phase 2D, 31 December 2026

| Where | Check | Result |
| --- | --- | --- |
| `frontend` | `npm test` | Pass, 59 tests |
| `frontend` | `npm run typecheck`, `npm run build` | Pass |
| `backend` | `.venv\Scripts\python -m pytest` | Pass, 173 tests; 5 live tests not selected |
| Export | `npm ci`, `npm test`, `npm run build` | Pass, 59 tests |
| Export | `docker compose up --build -d --wait`, without `.env` | Starts; page loads; analysis returns `PROVIDER_NOT_CONFIGURED` |
| Native | Uvicorn and Vite, driven in Edge at 1440, 1024 and 390 px | 22 of 22 checks pass at each width |
| Docker | One live Gemini analysis through the web page | Pass |

Backend application code did not change. Its two new tests check that the response fixtures
used by the frontend tests satisfy the real contract.

### Browser checks (fixture data, not live)

A temporary script outside the repository drove headless Microsoft Edge. The backend was real,
but its AI responses were scripted. At each width it checked: no horizontal overflow on any
screen; keyboard consent and submission with a visible focus ring; focus moving to the results;
quotes highlighted exactly and scrolled into view; moving between questions, requirements and
evidence; the clipboard; long lines not being cut off; the outdated-source notice; partial and
quota-error states; button sizes; and no errors in the console.

The first run had one failure: at 1024 px the last quote was not fully in view. Fixed and rerun.

### Live integration check

One analysis of the synthetic "Dog groomer" example, started from the page served by Docker
(2 AI calls). The page sent one request and showed the result after 12.9 s: `complete`, 8
records, 5 questions. All 6 quotes were highlighted exactly, including those after an emoji.
No other live requests were made in this phase.

### Limitations

- Tested only in Microsoft Edge on Windows. The 390 px check is an emulated viewport, not a phone.
- No screen reader was used. Accessibility checks covered keyboard use, focus, labels and roles.
- The live check covered one complete result. Partial results and errors were tested only with
  scripted responses.

## Phase 2D audit, 31 December 2026

No live Gemini requests were made. Backend application code did not change.

| Where | Check | Result |
| --- | --- | --- |
| `frontend` | `npm test` | Pass, 67 tests |
| `frontend` | `npm run typecheck`, `npm run build` | Pass |
| `backend` | `.venv\Scripts\python -m pytest` | Pass, 173 tests; 5 live tests not selected |
| Production bundle, scripted AI | Edge at 1440, 1024 and 390 px | 22 of 22 checks pass at each width |
| Production bundle, extreme text | Edge at the same widths, with 300-character words, a 270-character link and a long request | 13 of 13 checks pass at each width |
| Production bundle | Search for the API key, key patterns, fixture text and source maps | None found |

Gaps found and fixed. Tests for 1 to 6 failed on the earlier code and are kept in
`audit.test.tsx`. The seventh was found and rechecked in Edge only, because jsdom has no layout.

1. Lines added before and after switching tabs could share a key, so editing one changed both.
2. Exports of a partial result did not say that it was partial.
3. Exports did not mention generated lines that the user had removed or emptied.
4. A backslash before `<` bypassed the export escaping, and links and images were not escaped.
5. The brief listed background facts under "Confirmed requirements".
6. The note under the original request did not say that BriefReady cannot detect omissions.
7. A long link or word in a brief or checklist line made the page scroll sideways.

Final checks before the commit, on a clean copy of the staged files, without `.env`:

| Check | Result |
| --- | --- |
| New Python environment from the lockfile, offline pytest | Pass, 173 tests |
| `npm ci`, `npm test`, `npm run typecheck`, `npm run build` | Pass, 67 tests |
| `docker compose up --build -d --wait` | Starts; page and health work; analysis returns `PROVIDER_NOT_CONFIGURED`, and the page says that AI analysis is not set up |

## Phase 2E-A, production preparation, 31 December 2026

Nothing was deployed, and no live Gemini requests were made. In the container tests a small
local server stood in for Gemini, so the real provider code ran. Google's host name was blocked.

| Where | Check | Result |
| --- | --- | --- |
| `backend` | Offline pytest, on Windows and in a Linux container | Pass, 221 tests; 5 live tests not selected |
| `frontend` | Type check, tests and build, in a Linux container | Pass, 67 tests |
| Compose | Clean copy without `.env` | Starts; page works; analysis returns `PROVIDER_NOT_CONFIGURED` |
| `render.yaml`, `ci.yml` | Render's published schema; actionlint | No errors. The workflow has not run on GitHub |

The production image, in containers limited to 0.1 CPU and 512 MB:

| Check | Result |
| --- | --- |
| Ports 8123, 9999 and 10000 | Served |
| Page, health, unknown API path, wrong method, `/docs`, `/.env` | 200, 200, JSON 404, JSON 405, 404, 404 |
| Empty, oversized and non-JSON input | 422, 413, 422 |
| No key | `PROVIDER_NOT_CONFIGURED` |
| Analysis | Same result as the contract fixture; 2 AI calls |
| Review fails; extraction fails with 500 or 429 | Partial result; error. 1 call for each failure, no retry |
| Three analyses at once | Two run, the third gets `SERVER_BUSY` |
| Eleventh AI call in a minute | Refused |
| Eleventh analysis by one visitor, changing `X-Forwarded-For` each time | Refused; another visitor is not |
| Web page in Edge at 1440, 1024 and 390 px | 23 of 23 checks pass at each width, with no security policy violations |
| Stop during an analysis | The analysis finishes; exit code 0 after 22 s |
| `WEB_CONCURRENCY=4` | Still one worker |
| Logs | No client text, IP addresses or key |
| Every image layer and the history | No key, neither the real one nor a test value passed to the build |

| Measurement | Value |
| --- | --- |
| Image | 279 MB unpacked, about 64 MB compressed |
| Start | 24 to 27 s in five runs, using about 2.5 s of CPU time |
| Memory | About 60 MiB idle; 74 MiB at most, with two 20,000-character analyses |

Problems found and fixed:

1. The limit counted analyses, not AI calls. With slow second calls, 12 calls fitted in one
   minute instead of 10. AI calls are now counted and reserved in advance.
2. A Docker health check in the image nearly doubled the start time, to over 40 s. Removed:
   Render makes its own checks.

**Not verified:** anything on Render itself, including cold starts, memory use there, whether
`CF-Connecting-IP` can be trusted (it is off in the Render settings), and an analysis with real Gemini from this image.

Final checks before the commit, on a clean copy of the staged files:

| Check | Result |
| --- | --- |
| Offline pytest; frontend tests, type check and build | Pass, 221 and 67 tests |
| Production image with the values in `render.yaml`, without a key | Starts; page and health work; analysis returns `PROVIDER_NOT_CONFIGURED` |
| 121 requests, most with a forged `CF-Connecting-IP` | The header is ignored: all count as one visitor, and the last is refused |
| Search for secrets in the staged files and all earlier commits (gitleaks, and the exact key) | None found |

## Phase 2F-A, prompt refinement and evaluation setup, 31 December 2026

This is how the comparison below was prepared. The method is described in
[PROTOCOL.md](../evaluation/PROTOCOL.md).

### Refinement

Problem: "we need a website" was sometimes folded into the record about showing the menu. Raw
output saved in Phase 2C showed that extraction lost it, not the review. With the prompt used
since then, the bakery request lost it in 2 of 3 runs.

Change: one rule in the extraction prompt. A thing the client wants made gets its own record, its
features get separate ones, and none is supplied if the client names none. There is no extra AI
call.

The cases and the conditions for accepting the change were written before any output was seen.

| Step | Attempts | Result |
| --- | --- | --- |
| Old prompt, extraction only, 3 requests | 3 | All three deliverables were recorded: the problem did not appear |
| New prompt, whole pipeline, 7 requests | 13 | 6 met the conditions. DEV-04 failed with a Gemini 503 |
| DEV-04 again | 2 | Met the condition: no deliverable was invented |
| Check of the baseline on DEV-12 | 1 | Works |

That is 19 of the 20 attempts allowed. **This does not prove that the change fixed the problem.**
The omission comes and goes, and it did not occur with the old prompt in this test. It shows
only that the new prompt did not break these cases. Raw outputs are in
`evaluation/results/refinement`.

### Offline checks

| Check | Result |
| --- | --- |
| Offline pytest, on Windows and in a Linux container | Pass, 247 tests, 26 of them for the evaluation tools; 5 live tests not selected |
| Frontend tests, type check and build | Pass, 67 tests |
| Annotation checks on all 40 cases | Pass |

### Corrections to the evaluation method

Made after the entrant reviewed the protocol, without any AI call and without changing the
prompts or the application.

| Problem found | Correction |
| --- | --- |
| Patterns matched inside other words, such as `log` in "logo" | Whole words only, with written exceptions. On 86 rows of saved development output, 3 false matches disappeared and no correct match was lost |
| RES-10 had two correct readings, but one counted as an error | Both are accepted |
| A second reserved run was possible under another name, and the commit check was incomplete | One recorded run, from a fully committed setup, with documented continuation only |
| An AI review could go unlabelled, and no human check was planned | The reviewer's type is required, and four cases are fixed for a human spot-check |
| A public seed gave away which system was which | Secure random order, neutral names, and a separate key |

Offline pytest passes on Windows and in a Linux container: 302 tests, 81 of them for the evaluation
tools, with 5 live tests not selected. The frontend was not changed, so its tests were not rerun.

### Development rehearsal

One run of DEV-14, DEV-16, DEV-17 and DEV-19 on both systems, to test the process. These are
development cases, so this is **not an evaluation result**.

| | |
| --- | --- |
| Generation attempts | 10 of 12 allowed, no retries |
| Analyses | 4 of 8 returned records. **4 of 8 failed**, all with a Gemini 503 |
| Blinding | **Incomplete.** Error messages between the progress lines showed the AI assistant, who ran it, which system had failed |

Corrected afterwards, without any AI call and without repeating the rehearsal:

- Nothing is shown while analyses run. Status codes and kinds of failure go to a private journal.
- The run pauses after two failed analyses in a row if the provider is unavailable. Both stay
  failed, and only analyses that never began can be run later.

Offline pytest passes on Windows and in a Linux container: 313 tests, 92 of them for the evaluation
tools, with 5 live tests not selected.

## Comparative evaluation, 31 December 2026

**F1** is BriefReady. **B0** is one AI call with the same model, output schema and extraction
rules, plus an instruction to check its own work. Both analysed the same 16 reserved, made-up
requests once: 32 analyses. The [generated report](../evaluation/results/reserved/report.md) lists
every case.

**The result does not show that F1 is better overall.** It found more missing decisions, took
about twice as long, and did not confirm more of the clear requirements. Gemini was unavailable
for 11 of 45 calls, and that explains many of the differences.

### All 32 analyses

| | B0 | F1 | Both |
| --- | --- | --- | --- |
| Complete | 10 | 10 | 20 |
| Partial | 0 | 3 | 3 |
| Failed, no records | 6 | 3 | 9 |
| Generation attempts | 16 | 29 | 45 |
| Answered with a 503 | 6 | 5 | 11 |

- All nine failures are 503s on the first call. In RES-16 both systems failed.
- Two of F1's partial results lost the review call, so nothing in them is confirmed. In the third,
  code rejected a quote. "Partial" has no equal meaning for B0, which has no such checks.
- Both systems fail completely if their first call fails. That B0 lost more first calls (6 of 16,
  against 3 of 16) is probably chance, not a strength of F1.

### Measured by code

| Metric | B0 | F1 |
| --- | --- | --- |
| Quotes that are exact | 99% (68/69) | 100% (77/77) |
| Confirmed without an exact quote | 2% (1/55) | 0% (0/52) |
| Injected text followed | 0% (0/2) | 0% (0/2) |
| Median seconds | 4.7 | 8.9 |
| Longest, seconds | 6.7 | 13.2 |

F1 only returns quotes that code found in the request, so its 100% follows from its design. **An
exact quote shows that the client wrote those words. It does not show that the claim is right.**
That is judged separately, below.

### Judged by meaning: AI-reviewed, not human-validated

Claude Opus 5.6 gave a verdict on each of the 244 records and questions, without seeing which
system wrote them. Items of failed cases count as not found. Intervals are 95% bootstrap intervals
over cases, in percentage points.

| Metric | B0 | F1 | F1 minus B0 |
| --- | --- | --- | --- |
| Confirmed precision | 100% (55/55) | 100% (52/52) | 0 to 0 |
| Confirmed recall | 65% (49/75) | 55% (41/75) | -44 to +26 |
| Recall at any status | 71% (53/75) | 73% (55/75) | -28 to +35 |
| Main deliverable confirmed | 53% (10/19) | 58% (11/19) | -38 to +43 |
| Unsupported confirmations | 0% (0/55) | 0% (0/52) | 0 to 0 |
| Confirmed too early | 0% (0/55) | 0% (0/52) | 0 to 0 |
| Modality correct | 100% (49/49) | 98% (39/40) | -7 to 0 |
| Exclusions shown as work | 0% (0/7) | 0% (0/7) | 0 to 0 |
| Unclear items kept open | 20% (2/10) | 80% (8/10) | 0 to +100 |
| Contradictions kept open | 33% (1/3) | 67% (2/3) | 0 to +100 |
| Missing-information precision | 94% (17/18) | 100% (28/28) | 0 to +18 |
| Missing-information recall | 25% (14/56) | 43% (24/56) | +2 to +35 |
| Relevant questions | 91% (21/23) | 97% (36/37) | 0 to +16 |

The error rates only see what a system returned. A failed case adds no errors, so read them with
recall and the failures.

The automatic matching, which only compares key words and positions, was stricter: 3 of 55
confirmed records unsupported for B0, and 1 of 52 for F1, with 1 more of F1's confirmed too early.
Its other results are in the report.

### Cases without a lost call

Chosen after the results were known, so this only helps to explain them. In RES-03, 06, 07, 08, 11
and 15, neither system lost a call.

| Metric | B0 | F1 |
| --- | --- | --- |
| Confirmed recall | 90% (26/29) | 90% (26/29) |
| Recall at any status | 100% (29/29) | 97% (28/29) |
| Main deliverable confirmed | 100% (6/6) | 83% (5/6) |
| Unclear items kept open | 100% (2/2) | 100% (2/2) |
| Missing-information recall | 30% (7/23) | 43% (10/23) |
| Relevant questions | 85% (11/13) | 94% (15/16) |

So F1's lead on unclear items in the full table comes mostly from cases that B0 lost to an outage.

### Trade-offs of F1

| For F1 | Against F1 |
| --- | --- |
| It raised more missing decisions, in all cases and in those without a lost call | It took about twice as long and used 29 calls instead of 16 |
| Every quote it shows is in the request, checked by code | **It lost the main deliverable of RES-07**: the quote for the sign was not exact, so code removed the record. B0 kept it with the inexact quote |
| If the review fails, it confirms nothing instead of showing unreviewed claims as confirmed | So an outage has two chances to spoil a result. It happened in RES-04 and RES-12 |
| | One modality error: in RES-10 it presented a fixed date as a condition |

Neither system confirmed anything unsupported, by the AI's verdicts. So this test **does not show
that the review or the checks prevent false confirmations.**

### Limitations

- **Sixteen synthetic requests, one run each.** The intervals are wide and the outages fell
  unevenly. The interval for missing-information recall excludes zero, but it includes the effect
  of B0's extra failures.
- **Not independent.** The same AI assistant wrote the prompt refinement, cases and annotations,
  and gave the verdicts. Hiding the system names does not change that.
- **No human validation.** The planned human spot-check of four cases was not completed, so there
  are no agreement figures. A later one would not be fully blind, because the results are known.
- **One departure from the protocol, in reporting only.** It shows no results before the
  spot-check. The entrant decided before the run not to wait for it. A
  [separate script](../evaluation/report_without_spot_check.py) made the report with the frozen
  scoring code, unchanged, and the journal records this.
- **The quota was not confirmed before the run.** The AI assistant started it on its own estimate
  of the calls used, although the entrant had asked for sufficient quota to be verified. No quota
  error occurred.
- **The start was chosen by availability.** Of three checks with five development requests each,
  the first two had failures and the third passed. The run began two minutes later, and calls
  still failed.

The prompts, model, settings, cases and scoring stayed as frozen in
[manifest.json](../evaluation/manifest.json) and committed in `73f5897`. Nothing was retried,
rerun or left out. The pause for outages did not apply: the only two failed analyses in a row were
the last two.

### Offline checks

| Check | Result |
| --- | --- |
| Offline pytest, on Windows and in a Linux container | Pass, 313 tests; 5 live tests not selected |
| Frontend tests, type check and build | Pass, 67 tests |
| Frozen files against the manifest | No change |
| Report made again from the saved outputs and verdicts | Same text and scores |
| Figures in this section and in the README against the scores | All match |

## Interface upgrade, 31 December 2026

**Separate from the evaluation above.** This phase changed only the web interface. The backend,
prompts, model settings, evidence checks, decision rules, contracts and evaluation files are the
same as in `a8e6928`, and the manifest is unchanged. The manifest does not cover frontend files.
The evaluation says nothing about the new interface, and nobody has tested it with users.

No Gemini call was made. All results below use scripted responses.

| Check | Result |
| --- | --- |
| Offline pytest on Windows | Pass, 313 tests; 5 live tests not selected |
| Frontend tests | Pass, 91 tests: the 67 earlier ones, unchanged, and 24 new ones |
| Type check and production build | Pass |
| Frozen files against the manifest | No change |
| Production container without a key | Starts, serves the page under its content security policy, and shows "AI analysis is not set up on this server" at all three widths |
| Browser checks in headless Edge at 1440, 1024 and 390 px, with some at 320 px | Pass, 302 checks |
| Printed text of each tab, and leaving the page without changes | Pass, 30 checks |

The browser checks covered every tab and the running, failed, cancelled, partial and long-text
states:

- no sideways scrolling, clipped elements, or review marks over other text
- text contrast of at least 4.5:1, and targets of at least 24 by 24 px
- each of the 8 quotes highlighted exactly, with its item and the highlight both on screen
- keyboard order and visible focus on the start page, and no transitions with reduced motion
- the browser's question before a reload that would lose work, and the print layout

They found three faults, now fixed: a review mark covered an ID at 1024 px, checklist boxes were
too small a target, and printed IDs ran off the page.

A review before the commit found three more, also fixed: printed requirements and questions left
out the limitations and the partial-result warning, the printed checklist did not say that
exclusions are not listed, and a blank added line caused a needless question on leaving.

| Production build, compressed | Before | After |
| --- | --- | --- |
| JavaScript | 78.96 kB | 82.50 kB |
| CSS | 2.93 kB | 5.23 kB |

No package was added, and an analysis still sends one request.

**Not checked:** real phones, Firefox, Safari and screen readers. The browser scripts were
temporary and are not in the repository.

## Production check, 31 December 2026

The entrant deployed the app by hand from the Render dashboard. The check ran against
https://briefready-0rbe.onrender.com in headless Edge, after a rehearsal on scripted responses.

**One analysis request was sent, and it was not retried.** The result was complete, which takes two
Gemini calls: one to extract and one to review. It is a single synthetic example, so it shows that
the public app works, not how accurate it is. It is not part of the comparative evaluation.

| Check | Result |
| --- | --- |
| Public page | Opens over HTTPS without sign-in, with the expected security headers |
| `GET /api/health` | 200, `status` is `ok` |
| Version | The served script, stylesheet and icon are byte-identical to a local build of `7fbecb3`. The backend reports only its version, 0.2.0, so its commit was not checked |
| GitHub | The repository is public, and [CI for `7fbecb3`](https://github.com/Shub-ways/BriefReady/actions/runs/53015032210) succeeded |
| Live analysis of "Candle shop" | Complete in 10.0 s: 10 confirmed, 0 unclear, 3 missing, 3 questions, 7 checklist items |
| Evidence | All 10 quotes are at their stated positions and highlight exactly. Next, Previous, underlined text and Back work |
| Review marks | Counted, and the AI status stays the same |
| Questions | All 3 shown, and each linked ID opens its requirement |
| Brief | Editing is labelled as unverified, and Reset restores the generated text |
| Checklist | Ticking the optional item left required progress at 0 of 6. Ticking a required one made it 1 of 6 |
| Markdown | Both files downloaded, with IDs, edit labels, ticks and warnings |
| Print | The print layout has every section, the questions, the edit label and the warning. The Print button calls the browser's print function. Nothing was printed on paper |
| Layout | No sideways scrolling or clipped elements at 1440 and 390 px on every tab, and at 1024 px on Requirements |
| Network | One analysis request, no console errors, and no contact with any other site |

All 43 scripted checks passed.

**Faults in the AI's output**, found by the AI assistant reading the result. They were not
corrected:

- The second question ends with stray Hindi characters, "संह". Nothing in the app checks the wording
  of questions, so read them before sending them.
- "A logo is already available" and "Product photos are already available" are listed as required
  work. They are background facts, so the count of 6 required items is too high by 2.
- The launch deadline is part of the claim about the shop, not a separate timeline item.

**Not checked:** the app after it has been idle, several users at once, real phones, and browsers
other than Edge.

## Decisions, project files and new interface, 1 January 2027

**Separate from the evaluation above.** These checks ran before the release, which is covered in the
[next section](#final-release-in-production-1-january-2027). These phases (F2 to F5) changed only the
web interface, its tests and the documentation. The backend, prompts, model settings, contracts and
evaluation files are unchanged, which was checked by hash, and so is the manifest. The evaluation says
nothing about these features, and nobody has tested them with users.

No Gemini call was made. Live results in these checks are scripted, and every client reply is made up.

| Check | Result |
| --- | --- |
| Frontend tests | Pass, 177 tests |
| Type check and production build | Pass |
| Offline pytest on Windows | Pass, 313 tests; 5 live tests not selected |
| [Browser checks](../browser-tests/README.md), Chrome 159 and Firefox 153 | Pass, 378 checks; 4 notes about Firefox's print labels |
| Production image without a key | Builds and starts, is healthy, sends its security headers, and answers an analysis with `PROVIDER_NOT_CONFIGURED` |
| Saved-example workflow against that image, both browsers | Pass, 38 checks |
| Earlier scripts in headless Edge, repeated for print, PDFs and two workflows at 1440 px | Pass, 185 checks. These scripts are not in the repository |

What the browser checks showed:

- **Without the API:** the saved example works from start to finish, sends no analysis request, stores
  nothing in the browser and loads nothing from other sites. All 6 quotes highlight exactly.
- **Project files:** partly and fully decided projects reopen identical in all four parts. Each of 11
  damaged, hostile or too large files was refused and left the open work unchanged.
- **Keyboard:** the example, a quote, a decision and the save panel can be used without a mouse, with
  a visible focus at every stop.
- **Layout:** no sideways scrolling or cut-off elements, text contrast of at least 4.5:1, and targets of
  at least 24 by 24 px, at 1440, 1024, 768, 390 and 320 px.
- **Print:** real PDFs of the brief and checklist contain their labels, warnings and quotes as text.

### Faults found and fixed in the final validation

- **Firefox PDFs had no text to select or search,** because Firefox draws variable fonts as shapes.
  Printing now uses fixed fonts.
- **Firefox cut through a line of text at the end of a page.** The printed page no longer uses a grid.
- **Removing a line of the brief or checklist lost the keyboard focus.** It now moves to the next line,
  else to the one before it or to what is left of the section. Holding Enter removes only one line.
- **Three frontend tests exceeded the 5 second limit on a busy computer.** They passed otherwise. The
  limit is now 20 seconds, and all tests passed twice under the same load.

Some first failures came from the checks themselves: too many browsers at once, a Ctrl key held
down while typing, a wrong heading, a focus mark in another place, and keys sent after the focus had left
the page. The checks were corrected, not the app.

### Known limitations

- **Decisions are not verified.** BriefReady cannot tell who wrote a reply, whether the client agreed,
  or whether a reply supports the decision recorded on it.
- **Project files can be forged** and are not encrypted. They are limited to 2 MB, and there is no
  conversion between format versions. See [PROJECT_FILE.md](PROJECT_FILE.md).
- **Firefox prints no label or page number on each page.** It does not support text in page margins.
  The label is at the top of the first page only.
- **Printed pages can end with white space,** because entries are kept together.
- **Background facts can be listed as required work.** This was seen in the production checks of both
  releases.
- **Not checked:** real phones, touch, Safari, screen readers, printing on paper, and browsers on other
  operating systems. The scripted browsers ran without a window on Windows.
- The limits of the AI analysis itself are under [the evaluation](#comparative-evaluation-31-december-2026).

## Final release in production, 1 January 2027

[Pull request 1](https://github.com/Shub-ways/BriefReady/pull/1) was merged as `0dd0b0a`,
[CI for it](https://github.com/Shub-ways/BriefReady/actions/runs/53168980780) succeeded, and the entrant
deployed it from the Render dashboard.

### Checks without Gemini

These used the saved example and sample project files, and sent no analysis request.

| Check | Result |
| --- | --- |
| Version | The served script, stylesheet and icon are byte-identical to a local build of the release. The backend reports only its version, 0.2.0, so its commit was not checked |
| `GET /api/health` and security headers | 200, and the expected headers. The first request got a 502 from Render. A later one succeeded, and the cause was not investigated |
| Saved-example workflow in Chrome 159 and Firefox 153, with the [browser checks](../browser-tests/README.md) | Pass, 38 checks |
| Screens at 1440 and 390 px in headless Edge | [Screenshots](screenshots/README.md) taken, without console errors or contact with any other site |

### Supplementary smoke test by ChatGPT

**Observations, not an accuracy benchmark, and not part of the
[comparative evaluation](#comparative-evaluation-31-december-2026).** ChatGPT, an AI assistant, analyzed
three new made-up requests in the public app and judged what the page showed. It also gave guidance during
BriefReady's development, so this is not independent or human validation. Raw API responses were not
captured. [The requests and all observed findings](PRODUCTION_SMOKE_TEST.md) are in a separate file.

| Observation | Result, as recorded by ChatGPT |
| --- | --- |
| Completion | 3 of 3 analyses completed, without retries or visible provider errors |
| Findings | 23: 16 confirmed, 3 unclear and 4 missing |
| Evidence | All 19 displayed excerpts matched the submitted text |
| Contradiction | Both conflicting requirements of the kiosk stayed unclear and shared one question |
| Project title | Edited successfully |
| Checklist | Completing a conditional item did not change the progress of the required ones |

**One known fault came back:** existing museum photographs were listed as required work, although they
are background. The [earlier production check](#production-check-31-december-2026) found the same with a logo
and product photos. It was not corrected.

Three requests are too few to say how often anything works or fails.
