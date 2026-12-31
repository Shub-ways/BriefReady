# Data contracts

Defined in `backend/app/contracts.py`. The backend enforces every rule on this
page except those listed under "Planned for Phase 2C".

## Original text

`original_text` is returned exactly as received, including whitespace, line
endings and Unicode form. Nothing trims or normalises it.

| Rule | Error code |
| --- | --- |
| Must contain a visible character (not only spaces, control or zero-width characters) | `INPUT_EMPTY` |
| At most 20,000 Unicode code points | `INPUT_TOO_LONG` |
| Must be valid Unicode (no lone surrogates) | `INVALID_REQUEST` |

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

Records use IDs like `REQ-001`, questions `Q-001` and checklist items `DEL-001`.
IDs are unique within one analysis. They do not identify the same requirement
across separate analyses.

## Evidence offsets

A record cannot repeat the same evidence. A quote that occurs more than once in the
text must be resolved from exact surrounding context. If it is still ambiguous, it is
rejected and reported as an `evidence_rejected` issue; no occurrence is ever chosen
silently. The contract can only check that offsets match the quote, so Phase 2C must
enforce this when it computes them.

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
| Clarification question (`high`, `medium` or `low` priority) | `unclear` and `missing` records |
| Brief statement | `confirmed` records |
| Checklist item | `confirmed` records that are not `excluded` |

Each must reference at least one record, without repeats. A checklist item also
carries a `modality` of `required`, `conditional` or `optional`, which must equal
that of every record it references. Optional and conditional work therefore cannot
be listed as mandatory, and the UI must show the difference. The condition itself is
on the referenced record.

A reference proves that a link exists, not that the
wording is faithful to it; that needs the AI review stage and the user.

## Incomplete results and failures

- `complete`: no issues, and both brief and checklist are present.
- `partial`: a usable result with at least one entry in `issues` saying which stage
  fell short. The brief or checklist may be null.
- Nothing usable: an error response. A result with no requirement records is rejected.

There are no confidence scores. Unknown fields, including `confidence`, are rejected.

## Errors

```json
{"error": {"code": "INPUT_EMPTY", "message": "...", "retryable": false}}
```

Branch on `code`; messages may change. Responses never echo the submitted text.

| Code | HTTP | Retryable |
| --- | --- | --- |
| `INPUT_EMPTY`, `INPUT_TOO_LONG`, `INVALID_REQUEST` | 422 | No |
| `NOT_FOUND` | 404 | No |
| `METHOD_NOT_ALLOWED` | 405 | No |
| `PROVIDER_NOT_CONFIGURED` | 503 | No |
| `PROVIDER_RATE_LIMITED` | 503 | Yes |
| `PROVIDER_TIMEOUT` | 504 | Yes |
| `PROVIDER_UNAVAILABLE` | 502 | Yes |
| `PROVIDER_REFUSED` | 502 | No |
| `PROVIDER_INVALID_OUTPUT` | 502 | Yes |
| `INTERNAL_ERROR` | 500 | No |

The `PROVIDER_*` codes are defined but nothing raises them yet.

## Privacy and storage

Client requests may be sensitive, so the app does not store them by default. Error
responses and validation logs leave out the submitted text. Checklist edits will live
only in browser state, so a refresh loses them; copy and export come in a later phase.

## Planned for Phase 2C

- The analysis endpoint itself.
- Computing offsets from the AI's quotes, with the rule above for repeated quotes.
- A request body size limit in bytes, checked before parsing.
- Limits on the number of records and the length of generated text.
