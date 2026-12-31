# Data contracts

Defined in `backend/app/contracts.py`, which rejects any response that breaks a rule on
this page. [ARCHITECTURE.md](ARCHITECTURE.md) explains how a response is produced.

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /api/health` | - | `HealthResponse` |
| `POST /api/analyze` | `AnalysisRequest` | `AnalysisResponse`, or `ErrorResponse` on failure |

## Original text

`original_text` is returned exactly as received, including whitespace, line
endings and Unicode form. Nothing trims or normalises it.

| Rule | Error code |
| --- | --- |
| Must contain a visible character (not only spaces, control or zero-width characters) | `INPUT_EMPTY` |
| At most 20,000 Unicode code points | `INPUT_TOO_LONG` |
| Must be valid Unicode (no lone surrogates) | `INVALID_REQUEST` |
| Request body at most 256 KiB, checked before parsing | `REQUEST_TOO_LARGE` |

## Requirement records

Each record makes one atomic claim and has an `id`, `status`, `category`,
`modality`, `claim` and `reason`.

| Status | Meaning | Evidence | Allowed modality |
| --- | --- | --- | --- |
| `confirmed` | The client stated it | One or more quotes | Any except `undetermined` |
| `unclear` | Stated, but open to interpretation | One or more quotes | Any |
| `missing` | A needed decision the client never addressed | None; `reason` explains why it matters | `undetermined` only |

A `missing` record has no evidence field at all, so a quote cannot be attached.

| Modality | Example |
| --- | --- |
| `required` | "We need a shop" |
| `excluded` | "No blog" |
| `conditional` | "Add French if the budget allows"; `condition` holds the condition |
| `optional` | "A gallery would be nice" |
| `undetermined` | The text does not settle it |

The claim must include any negation itself. This matters for a conditional
exclusion such as "no blog if it delays launch", whose modality is `conditional`.

The category is `objective`, `context` (background facts), `functional`, `design`,
`content`, `technical`, `timeline`, `budget`, `legal`, `support` or `other`.

Records use IDs like `REQ-001`, questions `Q-001` and checklist items `DEL-001`.
IDs are unique within one analysis, and numbers may be skipped where a record was dropped.
They do not identify the same requirement
across separate analyses.

## Evidence offsets

A record cannot repeat the same evidence. A quote that occurs more than once in the
text is resolved from exact surrounding context. If it is still ambiguous, it is rejected
and reported as an `evidence_rejected` issue; no occurrence is ever chosen silently.

`quote` is an exact slice of the original text. `start` is inclusive and `end`
exclusive. Both count **Unicode code points**, which is how Python indexes strings,
so the backend checks that `original_text[start:end] == quote`.

JavaScript indexes strings in **UTF-16 code units**, where most emoji take two:

| `Hi 👋 we need a shop.` | Start of "we" |
| --- | --- |
| Python and the API | 5 |
| JavaScript | 6 |

Frontend code must therefore convert with `toUtf16Range` in
`frontend/src/contracts/offsets.ts` before slicing. Neither count matches visible
characters: `👩‍💻` is three code points and five UTF-16 units.

Browsers also rewrite CRLF as LF inside a textarea. Highlight against the
`original_text` in the response, never against the textarea's value.

## Questions, brief and checklist

These are separate structures that point to records by ID.

| Structure | May reference |
| --- | --- |
| Clarification question | `unclear` and `missing` records |
| Brief statement | The records that belong in its section |
| Checklist item | `confirmed` records that are not `excluded` |

Each must reference at least one record, without repeats. A checklist item also
carries a `modality` of `required`, `conditional` or `optional`, which must equal
that of every record it references. Optional and conditional work therefore cannot
be listed as mandatory, and the UI must show the difference. The condition itself is
on the referenced record.

Question priorities are `P1` (blocks scope or feasibility), `P2` (affects implementation or
acceptance) and `P3` (a preference or refinement).

The brief has six sections. Every record must appear in exactly one of them:

| Section | Records |
| --- | --- |
| `objective` | Confirmed and required, category `objective` |
| `confirmed_requirements` | Other confirmed and required records |
| `exclusions`, `conditional`, `optional` | Confirmed, by modality |
| `open_decisions` | `unclear` and `missing` |

The checklist must cover every confirmed, non-excluded record except those in the
categories `objective`, `context`, `timeline` and `budget`, which are not deliverables.

A reference proves that a link exists, not that the
wording is faithful to it; that needs the AI review stage and the user.

## Incomplete results and failures

- `complete`: every step ran, no issue was recorded, and both brief and checklist are
  present. See below for what this does not mean.
- `partial`: a usable result with at least one entry in `issues` saying which stage
  fell short. If the AI review failed, the brief and checklist are null and no record is
  confirmed.
- Nothing usable: an error response. A result with no requirement records is rejected.

Completeness is guaranteed only relative to the records in the response: each appears in
its brief section, and each deliverable one is in the checklist. **It is not guaranteed
relative to the original request.** The AI can overlook a requirement, and nothing detects
that. `complete` therefore never means "exhaustive" or "correct", and the UI must not
present it that way. Likewise, `confirmed` means that the quote is real and a second AI
review agreed with the interpretation, not that the interpretation is certain.

There are no confidence scores. Unknown fields, including `confidence`, are rejected.

## Errors

```json
{"error": {"code": "INPUT_EMPTY", "message": "...", "retryable": false}}
```

Branch on `code`; messages may change. Responses never echo the submitted text.

| Code | HTTP | Retryable |
| --- | --- | --- |
| `INPUT_EMPTY`, `INPUT_TOO_LONG`, `INVALID_REQUEST` | 422 | No |
| `REQUEST_TOO_LARGE` | 413 | No |
| `NO_REQUIREMENTS_FOUND` | 422 | No |
| `RATE_LIMITED` (this server's limit) | 429 | Yes, after `Retry-After` seconds |
| `SERVER_BUSY` | 503 | Yes, after `Retry-After` seconds |
| `NOT_FOUND` | 404 | No |
| `METHOD_NOT_ALLOWED` | 405 | No |
| `PROVIDER_NOT_CONFIGURED` | 503 | No |
| `PROVIDER_RATE_LIMITED` (Gemini's limit or quota) | 503 | Yes |
| `PROVIDER_TIMEOUT` | 504 | Yes |
| `PROVIDER_UNAVAILABLE` | 502 | Yes |
| `PROVIDER_REFUSED` | 502 | No |
| `PROVIDER_INVALID_OUTPUT` | 502 | Yes |
| `INTERNAL_ERROR` | 500 | No |

## Privacy and storage

Client requests may be sensitive, so the app does not store them by default. Error
responses and validation logs leave out the submitted text. Checklist edits will live
only in browser state, so a refresh loses them; copy and export come in a later phase.
