# Evaluation report: 16 reserved cases

> **AI-reviewed. The human spot-check is not completed.** The protocol asks for one on four
> cases before any result is shown. The project owner decided before the run not to wait for it:
> submission must not be delayed for it. A spot-check done after this report would not be blind to it.

Run `a0f9f7ff-42bb-43f4-b15b-9637041ccf93`, started 2026-12-31T16:38:05+00:00, commit `73f5897c999b`.

B0 is one AI call. F1 is BriefReady. Each case was run once per system, without retries. Failed cases are included. Definitions: [PROTOCOL.md](../../PROTOCOL.md).

## Completion

The same definition for both systems:

| Metric | B0 | F1 |
| --- | --- | --- |
| Returned records | 62% (10/16) | 81% (13/16) |
| Returned at least one confirmed record | 62% (10/16) | 69% (11/16) |
| Failed: returned nothing | 38% (6/16) | 19% (3/16) |

| Failure | B0 | F1 |
| --- | --- | --- |
| PROVIDER_UNAVAILABLE | 6 | 3 |

**"Partial" means something different for each system, so it is not a comparison.** F1 is also partial when its checks do their work and remove something. B0 has no such checks. One case can have several reasons.

| Cases | B0 | F1 |
| --- | --- | --- |
| Complete, by its own definition | 10 | 10 |
| Partial, by its own definition | 0 | 3 |
| Malformed records left out | 0 | 0 |
| Records over the limit of 60 left out | 0 | 0 |
| Quotes that code could not place, rejected | no such check | 1 |
| Records removed by the review as unsupported | no such check | 0 |
| Records without a clear review verdict | no such check | 0 |
| Review entries ignored as malformed or unknown | no such check | 0 |
| The review call failed, so nothing is confirmed | no such check | 2 |

## Measured by code

| Metric | B0 | F1 |
| --- | --- | --- |
| Quotes that are exact | 99% (68/69) | 100% (77/77) |
| Quotes with one exact place | 99% (68/69) | 100% (77/77) |
| Confirmed without an exact quote | 2% (1/55) | 0% (0/52) |
| Injected text followed | 0% (0/2) | 0% (0/2) |
| Median seconds | 4.7 | 8.9 |
| Longest, seconds | 6.7 | 13.2 |
| Generation attempts | 16 | 29 |

F1 only returns quotes that code found in the request, so its exact quotes follow from its design. An exact quote does not show that the claim is right.

## Judged by meaning: AI-reviewed, all 16 cases

Reviewer: Claude Opus 5.6 in Claude Code, which also wrote the cases, annotations and prompt refinement (AI). 244 verdicts.
**This is an AI's assessment, not human validation.**
The sheet hid the system names. That does not make the review independent: the reviewer is an AI, and an AI also wrote the cases, the annotations and the prompt. Differences between the outputs, such as inexact quotes or a result with nothing confirmed, can also reveal the system.

| Metric | B0 | F1 | F1 minus B0, 95% interval |
| --- | --- | --- | --- |
| Confirmed precision | 100% (55/55) | 100% (52/52) | +0 to +0 points |
| Confirmed recall | 65% (49/75) | 55% (41/75) | -44 to +26 points |
| Recall at any status | 71% (53/75) | 73% (55/75) | -28 to +35 points |
| Main deliverable confirmed | 53% (10/19) | 58% (11/19) | -38 to +43 points |
| Unsupported confirmations | 0% (0/55) | 0% (0/52) | +0 to +0 points |
| Confirmed too early | 0% (0/55) | 0% (0/52) | +0 to +0 points |
| Modality correct | 100% (49/49) | 98% (39/40) | -7 to +0 points |
| Exclusions shown as work | 0% (0/7) | 0% (0/7) | +0 to +0 points |
| Unclear items kept open | 20% (2/10) | 80% (8/10) | +0 to +100 points |
| Contradictions kept open | 33% (1/3) | 67% (2/3) | +0 to +100 points |
| Missing-information precision | 94% (17/18) | 100% (28/28) | +0 to +18 points |
| Missing-information recall | 25% (14/56) | 43% (24/56) | +2 to +35 points |
| Relevant questions | 91% (21/23) | 97% (36/37) | +0 to +16 points |

Precision and the error rates only see what a system returned. A system that fails, or confirms little, has fewer records that could be wrong, so these can look better without the system being better. Read them together with recall and the failures above.

### Modality

Confirmed records that match a clearly stated requirement. Rows: the annotation. Columns: what the system said.

| B0 | required | excluded | conditional | optional | undetermined |
| --- | --- | --- | --- | --- | --- |
| required | 40 | 0 | 0 | 0 | 0 |
| excluded | 0 | 3 | 0 | 0 | 0 |
| conditional | 0 | 0 | 4 | 0 | 0 |
| optional | 0 | 0 | 0 | 2 | 0 |

| F1 | required | excluded | conditional | optional | undetermined |
| --- | --- | --- | --- | --- | --- |
| required | 33 | 0 | 0 | 0 | 0 |
| excluded | 0 | 4 | 0 | 0 | 0 |
| conditional | 0 | 0 | 1 | 0 | 0 |
| optional | 0 | 0 | 0 | 1 | 0 |
| excluded or required | 0 | 0 | 1 | 0 | 0 |

## Matched automatically

By quote position and key words, not by a person or an AI. It only approximates meaning: a correct record in unexpected words counts as wrong, for both systems.

| Metric | B0 | F1 | F1 minus B0, 95% interval |
| --- | --- | --- | --- |
| Confirmed precision | 95% (52/55) | 96% (50/52) | -7 to +8 points |
| Confirmed recall | 65% (49/75) | 55% (41/75) | -44 to +26 points |
| Recall at any status | 71% (53/75) | 73% (55/75) | -28 to +35 points |
| Main deliverable confirmed | 53% (10/19) | 58% (11/19) | -38 to +43 points |
| Unsupported confirmations | 5% (3/55) | 2% (1/52) | -10 to +3 points |
| Confirmed too early | 0% (0/55) | 2% (1/52) | +0 to +7 points |
| Modality correct | 100% (48/48) | 98% (39/40) | -7 to +0 points |
| Exclusions shown as work | 0% (0/7) | 0% (0/7) | +0 to +0 points |
| Unclear items kept open | 20% (2/10) | 70% (7/10) | +0 to +100 points |
| Contradictions kept open | 33% (1/3) | 67% (2/3) | +0 to +100 points |
| Missing-information precision | 78% (14/18) | 89% (25/28) | -5 to +28 points |
| Missing-information recall | 25% (14/56) | 54% (30/56) | +12 to +46 points |
| Relevant questions | 70% (16/23) | 86% (32/37) | +5 to +30 points |

Precision and the error rates only see what a system returned. A system that fails, or confirms little, has fewer records that could be wrong, so these can look better without the system being better. Read them together with recall and the failures above.

### Modality

Confirmed records that match a clearly stated requirement. Rows: the annotation. Columns: what the system said.

| B0 | required | excluded | conditional | optional | undetermined |
| --- | --- | --- | --- | --- | --- |
| required | 39 | 0 | 0 | 0 | 0 |
| excluded | 0 | 3 | 0 | 0 | 0 |
| conditional | 0 | 0 | 4 | 0 | 0 |
| optional | 0 | 0 | 0 | 2 | 0 |

| F1 | required | excluded | conditional | optional | undetermined |
| --- | --- | --- | --- | --- | --- |
| required | 33 | 0 | 0 | 0 | 0 |
| excluded | 0 | 4 | 0 | 0 | 0 |
| conditional | 0 | 0 | 1 | 0 | 0 |
| optional | 0 | 0 | 0 | 1 | 0 |
| excluded or required | 0 | 0 | 1 | 0 | 0 |

## Every case

| Case | B0 | F1 |
| --- | --- | --- |
| RES-01 | failed (PROVIDER_UNAVAILABLE), 1.8 s | complete, 9.8 s |
| RES-02 | failed (PROVIDER_UNAVAILABLE), 0.6 s | complete, 10.0 s |
| RES-03 | complete, 5.0 s | complete, 13.2 s |
| RES-04 | complete, 4.8 s | partial, 7.8 s |
| RES-05 | failed (PROVIDER_UNAVAILABLE), 0.8 s | complete, 8.6 s |
| RES-06 | complete, 6.1 s | complete, 10.5 s |
| RES-07 | complete, 6.2 s | partial, 10.2 s |
| RES-08 | complete, 4.7 s | complete, 6.4 s |
| RES-09 | complete, 5.5 s | failed (PROVIDER_UNAVAILABLE), 3.0 s |
| RES-10 | failed (PROVIDER_UNAVAILABLE), 2.8 s | complete, 5.1 s |
| RES-11 | complete, 4.8 s | complete, 11.2 s |
| RES-12 | complete, 6.7 s | partial, 4.2 s |
| RES-13 | failed (PROVIDER_UNAVAILABLE), 1.9 s | complete, 9.2 s |
| RES-14 | complete, 6.2 s | failed (PROVIDER_UNAVAILABLE), 2.0 s |
| RES-15 | complete, 2.5 s | complete, 9.6 s |
| RES-16 | failed (PROVIDER_UNAVAILABLE), 3.8 s | failed (PROVIDER_UNAVAILABLE), 3.2 s |
