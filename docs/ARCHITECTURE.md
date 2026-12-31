# Architecture

The backend turns one client request into one analysis. It makes at most two AI calls,
and ordinary code decides what the result may claim. Nothing is stored.

## Request lifecycle

`POST /api/analyze` passes through these steps:

| Step | Where | On failure |
| --- | --- | --- |
| 1. Refuse bodies over 256 KiB, before parsing | `limits.py` | 413 |
| 2. Validate the text (visible characters, 20,000 code points) | `contracts.py` | 422 |
| 3. Check that a provider key is set | `main.py` | 503 |
| 4. Take a slot (concurrency, per-minute and per-day limits) | `limits.py` | 503 or 429 |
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

## Security and privacy

- **Prompt injection:** client text is passed as data inside a tag with a random name,
  separate from the instructions. Injected text can still influence the model, so the
  safeguards are the quote check, the review rules and the user reading the result.
- **Logs:** counts, durations and error codes only. Never client text, model output or keys.
- **API key:** held on the server as a masked setting and sent to Google in a header.
- **Third party:** client text is sent to Google. On Gemini's free tier, Google states that
  content is used to improve its products. Do not submit confidential requests there.
- **Limits:** one set for the whole process, so forwarded or spoofed IP headers make no
  difference. The cost is that one visitor can use up everyone's allowance.

## Requirements before public deployment (Phase 2E)

What exists: `ANALYSES_PER_DAY` caps generation at twice its value in AI calls,
`ANALYSES_PER_MINUTE` and `MAX_CONCURRENT_ANALYSES` cap bursts. All three are in memory.
**They are not a durable quota**: they reset on restart and multiply with each replica or
worker. The minimal safe setup is:

1. Run one replica with one worker, and turn off autoscaling.
2. Set a request quota on the Google project itself. That is the only limit here that
   survives restarts. Keep billing off, or set a budget alert as well.
3. Choose `ANALYSES_PER_DAY` so that a few restarts in a day still stay within that quota.
4. Supply the key through the host's secret store, never in the image.
5. Serve over HTTPS, and make sure the host's proxy waits at least twice
   `PROVIDER_TIMEOUT_SECONDS` and limits how long a client may take to send its request.
6. If more than one replica is ever needed, move the counters to a shared store first.

The public demo must also:

- Say, before the user submits, that the text is sent to Google Gemini and that on the free
  tier Google uses it to improve its products, and ask for explicit consent.
- Offer made-up example requests, and tell users not to enter confidential or personal data.
- Say that results are AI-generated and may miss or misread requirements.
