# Screenshots

All show the real app running in Microsoft Edge. The requests are made up.

## Current release, public app

**The saved example, not a live analysis.** Captured at https://briefready-0rbe.onrender.com on
1 January 2027. The analysis is a stored Gemini result for a made-up request, and every client reply in
these pictures is a made-up sample. No analysis was requested for them. Each has a 1440 px and a
390 px version, except the printed page.

| File | Shows |
| --- | --- |
| `release-start-1440.png`, `-390.png` | Start page |
| `release-evidence-1440.png`, `-390.png` | Understand: an unclear requirement, with its quote highlighted in the request |
| `release-decide-1440.png`, `-390.png` | Decide: the sample project [partially resolved](../sample-projects/partially-resolved.json), with 2 of 6 items open |
| `release-brief-1440.png`, `-390.png` | Deliver: the brief of the sample project [fully addressed](../sample-projects/fully-addressed.json) |
| `release-checklist-1440.png`, `-390.png` | Deliver: the checklist of the same project |
| `release-brief-print.png` | First page of the same brief as an A4 PDF |

## Live results from the public app, previous release

**These show the earlier interface.** They are kept because the results are live.

**Real Gemini output.** One analysis of the made-up "Candle shop" example at
https://briefready-0rbe.onrender.com on 31 December 2026. The app's default model is
`gemini-3.5-flash-lite`, but a response does not name its model, so this was not confirmed. All
files with a result show that same analysis, unedited unless the table says so.

| File | Shows |
| --- | --- |
| `production-start-1440.png` | Start page, before the analysis |
| `production-requirements-1440.png` | Requirements |
| `production-evidence-1440.png`, `-390.png` | A quote highlighted in the original request, with two items marked as reviewed |
| `production-questions-1440.png` | Questions. The stray characters after the second one came from Gemini |
| `production-brief-1440.png` | Brief |
| `production-brief-print.png` | Print layout, with one line edited during the check |
| `production-checklist-1440.png`, `-390.png` | Checklist, with two items ticked during the check |

## Earlier live result

| File | Shows |
| --- | --- |
| `live-results-1440.png` | The "Dog groomer" example analyzed by `gemini-3.5-flash-lite` through the local Docker setup. **Shows the earlier interface**, from before the upgrade |

## Fixture results

**These also show the earlier interface,** as it was on 31 December 2026.

**These do not show Gemini output.** The real page was served the scripted "Festival app" result
that the frontend tests use, so they show the interface, not the quality of the AI.

| File | Shows |
| --- | --- |
| `fixture-start-1440.png`, `fixture-start-390.png` | Start page |
| `fixture-results-1440.png` | Requirements |
| `fixture-evidence-1440.png`, `-1024.png`, `-390.png` | A quote highlighted in the original request |
| `fixture-questions-1440.png` | Questions |
| `fixture-brief-1440.png`, `-390.png` | Brief |
| `fixture-brief-print.png` | Print layout, with one edited line |
| `fixture-checklist-1440.png`, `-390.png` | Checklist |
| `fixture-partial-1440.png` | A partial result, after the AI review failed |

`before/` has the interface as it was in commit `a8e6928`, with the same scripted result.
