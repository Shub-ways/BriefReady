# Architecture

The backend turns one client request into one analysis. It makes at most two AI calls,
and ordinary code decides what the result may claim. Nothing is stored.

## Request lifecycle

`POST /api/analyze` passes through these steps:

| Step | Where | On failure |
| --- | --- | --- |
| 1. Refuse bodies over 256 KiB or slower than 20 s, before parsing | `limits.py` | 413 |
| 2. Validate the text (visible characters, 20,000 code points) | `contracts.py` | 422 |
| 3. Take a slot (concurrency, AI call budgets, limits per visitor) | `limits.py` | 503 or 429 |
| 4. Check that a provider key is set | `main.py` | 503 |
| 5. **AI call 1**: extract candidate records | `prompts.py`, `provider.py` | Error, no result |
| 6. Drop malformed candidates and find each quote in the text | `pipeline.py`, `evidence.py` | Reported as an issue |
| 7. **AI call 2**: review the remaining records | `prompts.py`, `provider.py` | Partial result, nothing confirmed |
| 8. Apply the review rules | `pipeline.py` | Reported as an issue |
| 9. Assemble the brief, checklist and questions | `brief.py` | - |
| 10. Check the whole response against the contract | `contracts.py` | 500 |

Only `provider.py` knows about Gemini. Tests replace it with scripted responses.

## Evidence verification

The AI supplies a quote and the text on either side of it, never an offset. Any offset it
sends anyway is ignored. `evidence.py` then searches the original text exactly:

- No match, including any change of case, spacing, punctuation or Unicode form: rejected.
- One match: accepted, and the server computes the offsets.
- Several matches: accepted only if the surrounding text fits exactly one of them.
  Otherwise rejected, never guessed. Only whitespace touching the quote may differ.

A record whose quotes are all rejected is dropped. If some survive, the record continues
to review with those only. This step proves that the client wrote the words. It does not
prove that the claim interprets them correctly.

A condition must also appear in the original text, ignoring case. If it does not, it is
removed and the record becomes `unclear`.

## Review rules

The review can lower trust in a record but never raise it.

| Situation | Result |
| --- | --- |
| Supported, same modality | Unchanged |
| Supported, but `required` should be `optional` | Changed to `optional` |
| Supported, any other modality disagreement | `unclear`, modality `undetermined` |
| Unclear, overstated or missing a qualifier | `unclear` |
| Conflict reported by either side | Both sides `unclear` |
| Unsupported | Dropped and reported |
| Unsupported `missing` record (already answered or not needed) | Dropped, not reported |
| No decision, or more than one for the same record, even if one is malformed | `unclear` and reported |
| Decision for an unknown record, or malformed | Ignored and reported |
| Whole review failed | Every confirmed record becomes `unclear`; no brief or checklist |

An `unclear` or `missing` record can never become `confirmed`.

The review is a second opinion from the same fallible model. It is not proof.

## Brief, checklist and questions

These are assembled by code from the finished records, without another AI call:

- Every record appears in exactly one brief section.
- Every confirmed, non-excluded record is in the checklist, except background facts,
  objectives, timelines and budgets, which are not things to deliver.
- Open items are labelled "Not decided" or "Unclear" in the brief.
- Identical questions are merged. The eight most urgent are kept; any record whose
  question is left out still appears under open decisions.

## Two-call budget

The pipeline has one call site per stage and no loops. The Gemini SDK retries failed
requests up to five times by default, so it is set to one attempt. `attempts=0` would not
work: the SDK treats it as unset. Tests count the actual HTTP requests.

## Frontend

A React single-page app with no router, state library or UI kit.

| File in `frontend/src` | Responsibility |
| --- | --- |
| `useAnalysis.ts` | One request at a time; cancels, and ignores late responses |
| `api.ts` | Calls the API, maps failures to codes, and discards any result whose text or quotes do not match what was sent |
| `components/RequestForm.tsx` | Input, limits, consent and examples |
| `components/Hero.tsx` | Start page: the three ways to begin, and a preview drawn from the saved example |
| `components/Results.tsx` | Project title, notices, the steps Understand, Decide and Deliver, and the state they share |
| `components/RequirementsView.tsx`, `lib/requirements.ts` | Requirement list: filters, grouping and review marks |
| `components/SourcePanel.tsx` | Evidence inspector: the original request, with quotes highlighted |
| `components/QuestionsView.tsx`, `components/TopicCard.tsx` | Questions, client replies and decisions, linked to their requirements |
| `components/WorkingCopyView.tsx`, `lib/workingCopy.ts` | Editing for both the brief and the checklist |
| `lib/decisions.ts` | Replies, decisions and their history, and the warnings about them |
| `lib/project.ts`, `components/OpenProject.tsx`, `components/SaveProject.tsx` | Project files: writing, checking and opening |
| `lib/origin.ts`, `lib/example.ts`, `components/OriginNotice.tsx` | Where a result comes from, and its label |
| `components/PrintDocument.tsx` | The A4 document for print and PDF, separate from the editing screen |
| `components/FilesView.tsx` | All exports in one list |
| `components/ChecklistProgress.tsx` | Separate counts for required, conditional, optional and added items |
| `lib/exports.ts` | Markdown and plain-text exports |

- **The analysis is read-only.** Edits go to separate working copies, labelled "edited" or
  "added" on screen and in exports. A new analysis starts new copies.
- **Review marks are the user's own.** "Reviewed by you" is kept in page memory, apart from the
  records. It changes no AI status, sends nothing, and is not part of the exports.
- **The project title is never invented.** It is a confirmed goal, else the first confirmed
  requirement, else the opening words of the request. The page says which one it is. A title the
  user writes is labelled as theirs.
- **Unsaved work is protected.** The browser asks before the page closes, and the page asks before
  a new analysis replaces the results, if there are review marks or changes not downloaded.
- **Background facts have their own brief section.** The API lists confirmed context,
  timelines and budgets under `confirmed_requirements`. The page shows them under "Background
  and limits", using the categories of the linked records. The contract is unchanged.
- **Decisions are a layer on top.** A decision links requirement IDs, an outcome, the user's reading
  and a copy of the replies as they read at that time. It never changes an AI status. Whatever has no
  settled outcome stays open. Every change is added to a history.
- **The origin is always shown.** A result is live, the saved example, or from a project file. The
  last two carry a label on screen, in exports and in print. A failed request never falls back to the
  example.
- **Exports carry their warnings.** They state that the AI can be wrong, that a result is
  partial and why, and how many generated lines the user removed. Text is escaped so that it
  cannot become HTML, a link or an image. They also name decisions that rest on made-up sample replies, and
  replies changed after a decision. These warnings stay when the appendices are switched off.
- **Results keep their own source.** Evidence is shown against the response's
  `original_text`, never the editor. A notice appears when the two differ.
- **Nothing is retried automatically.** The page stops waiting after 120 seconds. Raise
  `ANALYSIS_TIMEOUT_MS` if `PROVIDER_TIMEOUT_SECONDS` is set above 55.
- **Cancelling stops the page from waiting, not the server.** The backend finishes the
  analysis, so the AI calls may still count towards the quota.
- **Nothing is persisted.** No cookies, local storage or analytics. A project lasts only in a
  [file the user saves](PROJECT_FILE.md).
- **Print uses fixed fonts.** Firefox draws variable fonts as shapes, which leaves a PDF without
  text to select or search.

The unit tests run in a simulated page. The [browser checks](../browser-tests/README.md) run the
production build in Chrome and Firefox.

## Security and privacy

- **Prompt injection:** client text is passed as data inside a tag with a random name,
  separate from the instructions. Injected text can still influence the model, so the
  safeguards are the quote check, the review rules and the user reading the result.
- **Logs:** counts, durations and error codes only. Never client text, model output or keys.
- **API key:** held on the server as a masked setting and sent to Google in a header.
- **Third party:** client text is sent to Google. On Gemini's free tier, Google states that
  content is used to improve its products. Do not submit confidential requests there.
- **Project files:** contain the client's request, replies and decisions as plain text, and the page
  says so before saving. An opened file is checked and treated as untrusted. Its text goes to Google
  only if the user submits it again and agrees.
- **Saved example:** is part of the web app. Exploring it sends no project text anywhere.
- **Limits:** AI calls are budgeted for the whole process, and analyses also for each visitor.
  `X-Forwarded-For` is never read. A visitor's address comes from a proxy header only if
  `CLIENT_IP_HEADER` is set. All counts are in memory, so they are not a durable quota.

## Production

One container serves the web app and the API. See [DEPLOYMENT.md](DEPLOYMENT.md) for the setup,
the limits and their gaps. `app/web.py` adds the web app and the security headers, and does
nothing unless `FRONTEND_DIR` is set. If more than one replica is ever needed, move the
counters to a shared store first.

The public demo must keep what the web app already does:

- Say, before the user submits, that the text is sent to Google Gemini and that on the free
  tier Google uses it to improve its products, and ask for explicit consent.
- Offer made-up example requests, and tell users not to enter confidential or personal data.
- Say that results are AI-generated and may miss or misread requirements.
