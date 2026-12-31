# BriefReady

BriefReady turns a vague client request into a clear project brief: confirmed
requirements backed by exact quotes, unclear statements, missing decisions,
prioritized clarification questions and an editable deliverables checklist.

Team ScopeProof's solo entry for the MeetAndHack Hackathon final round.

## Status

This is the foundation only. **Request analysis is not built yet**, and no
endpoint pretends otherwise.

| Part | State |
| --- | --- |
| `GET /api/health` and a page that shows the connection | Working |
| Typed data contracts with validation rules | Working, tested |
| AI extraction and review, brief and checklist UI | Not started |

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

No API key is needed yet. `.env.example` lists the variables reserved for the AI
provider. Keys belong only in the git-ignored `.env`, never in frontend code.

## Test

```powershell
cd backend
.venv\Scripts\python -m pytest

cd ..\frontend
npm test
npm run build      # type-checks, then builds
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

- [Data contracts](docs/CONTRACTS.md)
- [Validation record](docs/VALIDATION.md)
- [AI assistance and dependencies](docs/DISCLOSURE.md)
