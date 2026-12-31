# Screenshots

All show the real app running in Microsoft Edge. The requests are made up.

## Live results from the public app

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
