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
