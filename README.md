# BriefReady

BriefReady turns a vague client request into a clear project brief: confirmed
requirements backed by exact quotes, unclear statements, missing decisions,
prioritized clarification questions and an editable deliverables checklist.

Team ScopeProof's solo entry for the MeetAndHack Hackathon final round.

## Status

The app works locally, from request to exported brief. The production image is ready and
tested locally. It is not deployed yet.

| Part | State |
| --- | --- |
| Web app: request, evidence explorer, questions, editable brief and checklist, export | Working, tested |
| `POST /api/analyze`: extraction, quote checks, AI review, brief, checklist | Working, tested |
| Production image and Render settings | Tested locally |
| Public deployment | Not started |

The AI can misread a request or miss a requirement. BriefReady checks that every quote is
real and runs a second AI review, but it cannot detect omissions. A person should compare
the result with the original request before relying on it.

![Results with a highlighted quote](docs/screenshots/live-results-1440.png)

*A live Gemini analysis of the made-up "Dog groomer" example.
[More screenshots](docs/screenshots/README.md).*

## Use it

1. Paste a client request, or load one of the synthetic examples.
2. Agree to send the text to Google Gemini. This is asked before every analysis.
3. **Requirements:** choose a quote to see it highlighted in the original request. Text
   quoted by any item is underlined. This is a reading aid, not a check for omissions, so
   compare the whole request with the results yourself.
4. **Questions:** copy them, one by one or all together, to send to the client.
5. **Brief** and **Checklist:** edit your working copy, then copy it or download it as
   Markdown. Your changes are labelled as unverified, and the analysis itself never changes.

Nothing is saved. Reloading the page clears the request, the results and your edits.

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
- [Deployment](docs/DEPLOYMENT.md)
- [Screenshots](docs/screenshots/README.md)
- [Validation record](docs/VALIDATION.md)
- [Evaluation protocol](evaluation/PROTOCOL.md) (prepared, not run yet)
- [AI assistance and dependencies](docs/DISCLOSURE.md)
