# BriefReady

BriefReady turns a vague client request into a clear project brief: confirmed
requirements backed by exact quotes, unclear statements, missing decisions,
prioritized clarification questions and an editable deliverables checklist.

Team ScopeProof's solo entry for the MeetAndHack Hackathon final round.

**Try it: https://briefready-0rbe.onrender.com** (no sign-in). Use made-up text only, because it is
sent to Google Gemini.

## Status

The app is deployed on Render and works from request to exported brief. It was
[checked again after the final release](docs/VALIDATION.md#final-release-in-production-1-january-2027)
on 1 January 2027. It runs on free tiers, so an analysis can fail when Gemini is busy or a limit is
reached.

| Part | State |
| --- | --- |
| Web app: request, evidence explorer, questions, editable brief and checklist, export | Working, tested |
| Client replies, decisions, saved example, project files | Working, tested |
| `POST /api/analyze`: extraction, quote checks, AI review, brief, checklist | Working, tested |
| Production image and Render settings | Working, tested |
| Public deployment | [Live](https://briefready-0rbe.onrender.com), checked on 1 January 2027 |

The AI can misread a request or miss a requirement. BriefReady checks that every quote is
real and runs a second AI review, but it cannot detect omissions. A person should compare
the result with the original request before relying on it.

![An unclear requirement beside the original request, with its quote highlighted](docs/screenshots/release-evidence-1440.png)

*The saved example in the public app: a stored Gemini result for a made-up request, not a live analysis.
[More screenshots, including live results](docs/screenshots/README.md).*

## Evaluation

BriefReady was compared with one strong AI call that uses the same model and extraction rules, on
16 made-up requests. **The result does not show that BriefReady is better overall.** Gemini
answered 11 of the 45 calls with a 503, and that explains many of the differences. Failed cases
are included below.

| | One AI call | BriefReady |
| --- | --- | --- |
| Complete, partial, failed | 10, 0, 6 of 16 | 10, 3, 3 of 16 |
| Confirmed records that were right | 100% (55/55) | 100% (52/52) |
| Clear requirements that were confirmed | **65% (49/75)** | 55% (41/75) |
| Missing decisions that were raised | 25% (14/56) | **43% (24/56)** |
| Quotes that are exact | 99% (68/69) | 100% (77/77), by design |
| Median time | **4.7 s** | 8.9 s |

An AI judged the meaning, and the same AI wrote the cases, so these are **AI-reviewed results, not
human validation**. An exact quote does not prove that a claim is right.
[All metrics, trade-offs and limitations](docs/VALIDATION.md#comparative-evaluation-31-december-2026).

The evaluation covers the AI analysis only. The interface was redesigned afterwards. That changed
no prompt, model, rule or API, and the evaluation says nothing about the interface.

## Use it

1. Paste a client request, or load one of the synthetic examples.
2. Agree to send the text to Google Gemini. This is asked before every analysis.
3. **Understand:** read what the AI found. Choose a quote to see it highlighted in the original
   request, or choose underlined text to find its item. Underlining is a reading aid, not a check
   for omissions, so compare the whole request with the results yourself. Tick "Reviewed by you" to keep
   track. That is your own note: it does not verify an item or change its AI status.
4. **Decide:** edit the questions if needed and copy the message for the client. Then paste each reply
   and record what it settles: required, optional, conditional, excluded or still open. Replies
   and decisions are your own record, labelled as not verified. They never change an AI finding
   or make it confirmed, and you can edit or reopen them.
5. **Deliver:** the brief and the checklist, with recorded decisions and their source. Edit your
   working copy and its title, then copy it, download it as Markdown, or choose "Print or save as
   PDF" for an A4 document. The warnings and labels are always printed. The quotes and the record
   of decisions behind it are optional. Your changes are labelled as
   unverified, and the analysis itself never changes. The checklist counts required, conditional
   and optional items separately.
6. **Save project** downloads a file with all of this, and **Open project file** restores it.
   The file contains the client's text and replies, unencrypted.
   [Format, checks and limits](docs/PROJECT_FILE.md).

Nothing is saved by itself. Reloading the page clears the request, the results, your edits,
replies, decisions and review marks. The page asks first if there is unsaved work.

### Without a live analysis

**Explore the saved example** shows a stored result and never calls Gemini, so it also works when
the analysis service is down. It is labelled "Saved example — not live AI analysis" on every
screen, export and printed page. A failed live request never falls back to it.

- **What it is:** the unedited result of development case DEV-06 on 31 December 2026
  ([capture](evaluation/results/refinement/after-DEV-06.json)). A test compares the two. The
  request is made up, and so are the sample client replies.
- **Why this one:** it has two pairs of statements that pull against each other, which shows the
  decision steps well. It is one selected case that was also used to refine the prompt. It is not
  evidence of typical quality. The [evaluation](#evaluation) is.

## Set up the AI provider

1. Create a key at https://aistudio.google.com/apikey.
2. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`. Git ignores `.env`.

The other settings are optional and explained in that file. Without a key the app still
starts, and analysis returns `PROVIDER_NOT_CONFIGURED`.

Client text is sent to Google. On the free tier, Google states that content is used to
improve its products, so do not submit confidential requests.

## Run with Docker

```
docker compose up --build --wait
```

Open http://127.0.0.1:8080. Stop with `docker compose down`.

## Run without Docker

Needs Python 3.11 and Node 22.12 or later. Commands are for PowerShell.

Backend, in the first terminal:

```powershell
cd backend
py -3.11 -m venv .venv
.venv\Scripts\python -m pip install --require-hashes -r requirements-dev.txt
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

Frontend, in a second terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Interactive API docs are at http://127.0.0.1:8000/docs.

## Deploy

[Deployment guide](docs/DEPLOYMENT.md): the production image, Render setup, limits and checks.

## Call the API directly

With either setup running (use port 5173 without Docker):

```powershell
$body = @{ original_text = "We need a booking page for our yoga studio. No online payments." } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8080/api/analyze -Method Post -ContentType "application/json; charset=utf-8" -Body $body | ConvertTo-Json -Depth 8
```

## Test

```powershell
cd backend
.venv\Scripts\python -m pytest

cd ..\frontend
npm test
npm run build      # type-checks, then builds
```

[Browser checks](browser-tests/README.md) run the production build in Chrome and Firefox. They are
separate, because they need both browsers.

These tests are offline and use scripted AI responses. GitHub Actions is set up to run them, and
to build the production image, without a key. To call the real Gemini API with
five made-up requests (up to 10 AI calls from your quota), opt in and read the output:

```powershell
cd backend
.venv\Scripts\python -m pytest -m live -s
```

## Change a contract

The Pydantic models in `backend/app/contracts.py` are the source of truth. After
editing them, regenerate both derived files. Tests fail if either is out of date.

```powershell
cd backend
.venv\Scripts\python scripts\export_schema.py
cd ..\frontend
npm run contracts:generate
```

## Update Python dependencies

Edit `requirements.in` or `requirements-dev.in`, then recompile with
[uv](https://docs.astral.sh/uv/), in this order:

```powershell
cd backend
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.in -o requirements.txt
uv pip compile --universal --python-version 3.11 --generate-hashes requirements-dev.in -o requirements-dev.txt
```

## Documentation

- [Architecture and decision rules](docs/ARCHITECTURE.md)
- [Data contracts](docs/CONTRACTS.md)
- [Project files](docs/PROJECT_FILE.md)
- [Known limitations](docs/VALIDATION.md#known-limitations)
- [Deployment](docs/DEPLOYMENT.md)
- [Screenshots](docs/screenshots/README.md)
- [Validation record](docs/VALIDATION.md)
- [Supplementary production smoke test](docs/PRODUCTION_SMOKE_TEST.md), separate from the evaluation
- [Evaluation protocol](evaluation/PROTOCOL.md) and
  [generated report](evaluation/results/reserved/report.md)
- [AI assistance and dependencies](docs/DISCLOSURE.md)
