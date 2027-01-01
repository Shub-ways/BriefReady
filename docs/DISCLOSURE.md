# AI assistance and dependencies

## AI assistance

| Phase | Tool | What it did |
| --- | --- | --- |
| 2B, 31 December 2026 | Claude Code (Claude Opus 5.6) | Wrote the scaffold, contracts, tests, Docker setup and documentation from the entrant's written specification, and ran the checks in `VALIDATION.md` |
| 2B audit, 31 December 2026 | Claude Code (Claude Opus 5.6) | Audited the scaffold against the entrant's checklist, fixed the gaps found and added regression tests |
| 2C, 31 December 2026 | Claude Code (Claude Opus 5.6) | Wrote the analysis pipeline, prompts, API, tests and documentation from the entrant's written specification, ran the live tests and adjusted the prompts after reading the output |
| 2C audit, 31 December 2026 | Claude Code (Claude Opus 5.6) | Audited the pipeline against the entrant's checklist with offline probes, fixed the gaps found, added regression tests and repeated the live tests |
| 2D, 31 December 2026 | Claude Code (Claude Opus 5.6) | Designed and wrote the web interface, its tests, the synthetic examples and the icons and logo from the entrant's written specification, ran the browser checks and took the screenshots |
| 2D audit, 31 December 2026 | Claude Code (Claude Opus 5.6) | Audited the web interface against the entrant's checklist, fixed the gaps found, added regression tests and retook the fixture screenshots |
| 2E-A, 31 December 2026 | Claude Code (Claude Opus 5.6) | Wrote the production image, limits, Render and CI configuration, tests and deployment guide from the entrant's written specification, and tested them locally |
| 2F-A, 31 December 2026 | Claude Code (Claude Opus 5.6) | Refined the extraction prompt, and wrote the evaluation protocol, baseline, tools, tests, and all synthetic cases with their annotations. The same assistant wrote the prompt and the cases, so they are not independent of each other |
| 2F-B, 31 December 2026 | Claude Code (Claude Opus 5.6) | Ran the reserved evaluation, gave all 244 verdicts on meaning, wrote the reporting script and the text about the results. **The semantic results are AI-reviewed, not human-validated** |
| Interface upgrade, 31 December 2026 | Claude Code (Claude Opus 5.6) | Redesigned the web interface and added review marks, the evidence inspector, printing and warnings about unsaved work, with tests and screenshots, from the entrant's written specification. Did not change the evaluated AI pipeline |
| Production check, 31 December 2026 | Claude Code (Claude Opus 5.6) | Checked the public app after the entrant deployed it, with one live analysis, took the screenshots and wrote up the results |
| Decision workflow (F2), 1 January 2027 | Claude Code (Claude Opus 5.6) | Audited the product, then designed and wrote the recording of client replies and decisions, its tests and the scripted walkthrough, from the entrant's written criteria. Did not change the evaluated AI pipeline |
| Saved example and project files (F3), 1 January 2027 | Claude Code (Claude Opus 5.6) | Designed and wrote the saved example, the project file format, its checks, tests and documentation, and the made-up sample replies, from the entrant's written criteria. Did not change the evaluated AI pipeline |
| Interface and documents (F4), 1 January 2027 | Claude Code (Claude Opus 5.6) | Designed and wrote the visual identity, start page, the three steps, the decision screen and the A4 documents, with tests and screenshots, from the entrant's written criteria. Did not change the evaluated AI pipeline |
| Final validation (F5), 1 January 2027 | Claude Code (Claude Opus 5.6) | Wrote and ran the browser checks, fixed the faults they found in Firefox's print output and in the keyboard focus, and updated the documentation. Did not change the evaluated AI pipeline |
| Production record, 1 January 2027 | Claude Code (Claude Opus 5.6) | Compared the public app with the release, ran the saved-example checks on it, took the screenshots and wrote up the results |
| Supplementary smoke test, 1 January 2027 | ChatGPT (OpenAI) | Analyzed three made-up requests in the public app and judged the results ([record](PRODUCTION_SMOKE_TEST.md)). This is an AI's review, not human validation |
| During development | ChatGPT (OpenAI) | Assisted with development guidance |

The entrant set the purpose, architecture, contract requirements and phase limits, and accepted
the evaluation protocol and the reserved cases. The entrant has not checked the AI's verdicts.
Update this table in each later phase.

BriefReady itself uses AI. Each analysis makes up to two calls to Google's Gemini API
(`gemini-3.5-flash-lite` by default): one to extract records and one to review them.
Finding quotes, applying the review rules and assembling the brief are ordinary code.

## Reused work

No code was copied from other projects or templates. The project uses these
open-source packages, with every transitive package pinned in the lockfiles.

| Package | Version | Licence | Use |
| --- | --- | --- | --- |
| FastAPI | 0.170.8 | MIT | Backend |
| Pydantic | 2.14.4 | MIT | Backend |
| pydantic-settings | 2.16.4 | MIT | Backend |
| Uvicorn | 0.58.0 | BSD-3-Clause | Backend |
| Google Gen AI SDK (`google-genai`) | 3.12.0 | Apache-2.0 | Backend |
| httpx2 | 2.18.4 | BSD-3-Clause and MIT | Backend and its tests |
| React, React DOM | 19.3.1 | MIT | Frontend |
| pytest | 9.2.0 | MIT | Backend tests |
| Vite | 8.4.6 | MIT | Frontend build |
| @vitejs/plugin-react | 6.4.0 | MIT | Frontend build |
| TypeScript | 7.1.2 | Apache-2.0 | Type checking |
| @types/react, @types/react-dom | 19.3.4, 19.3.0 | MIT | Type checking |
| Vitest | 5.1.2 | MIT | Frontend tests |
| @testing-library/react, dom, user-event | 16.3.3, 10.4.2, 14.6.15 | MIT | Frontend tests |
| jsdom | 31.3.0 | MIT | Frontend tests |
| selenium-webdriver | 4.40.0 | Apache-2.0 | Browser checks only, not part of the app |
| json-schema-to-typescript | 18.3.0 | MIT | Generates TypeScript contracts |

uv 0.14.0 compiled the Python lockfiles. Docker base images: `python:3.11-slim`,
`node:24-alpine` and `nginxinc/nginx-unprivileged:stable-alpine`.
