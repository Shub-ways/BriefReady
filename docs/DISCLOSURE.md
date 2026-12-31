# AI assistance and dependencies

## AI assistance

| Phase | Tool | What it did |
| --- | --- | --- |
| 2B, 31 December 2026 | Claude Code (Claude Opus 5.6) | Wrote the scaffold, contracts, tests, Docker setup and documentation from the entrant's written specification, and ran the checks in `VALIDATION.md` |
| 2B audit, 31 December 2026 | Claude Code (Claude Opus 5.6) | Audited the scaffold against the entrant's checklist, fixed the gaps found and added regression tests |

The entrant set the purpose, architecture, contract requirements and phase limits.
Update this table in each later phase.

BriefReady itself does not call an AI model yet. Gemini is the proposed provider,
and access to it has not been verified.

## Reused work

No code was copied from other projects or templates. The project uses these
open-source packages, with every transitive package pinned in the lockfiles.

| Package | Version | Licence | Use |
| --- | --- | --- | --- |
| FastAPI | 0.170.8 | MIT | Backend |
| Pydantic | 2.14.4 | MIT | Backend |
| Uvicorn | 0.58.0 | BSD-3-Clause | Backend |
| React, React DOM | 19.3.1 | MIT | Frontend |
| pytest | 9.2.0 | MIT | Backend tests |
| httpx2 | 2.18.4 | BSD-3-Clause and MIT | Backend tests |
| Vite | 8.4.6 | MIT | Frontend build |
| @vitejs/plugin-react | 6.4.0 | MIT | Frontend build |
| TypeScript | 7.1.2 | Apache-2.0 | Type checking |
| @types/react, @types/react-dom | 19.3.4, 19.3.0 | MIT | Type checking |
| Vitest | 5.1.2 | MIT | Frontend tests |
| json-schema-to-typescript | 18.3.0 | MIT | Generates TypeScript contracts |

uv 0.14.0 compiled the Python lockfiles. Docker base images: `python:3.11-slim`,
`node:24-alpine` and `nginxinc/nginx-unprivileged:stable-alpine`.
