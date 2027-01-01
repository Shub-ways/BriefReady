# Browser checks

These drive the installed Chrome and Firefox against the production build. They use scripted answers
and the saved example, and never contact Gemini.

Needs Node 22.12 or later, Chrome and Firefox. The first run downloads the matching browser drivers.

```powershell
cd frontend
npm ci
npm run build

cd ..\browser-tests
npm ci
npm test                              # everything, about 2 minutes
npm test -- firefox print             # one browser, one check
npm test -- http://127.0.0.1:10000/   # the saved-example workflow against a running app
```

| Check | What it does |
| --- | --- |
| `workflow` | With the API unreachable: explore the saved example, read every quote, edit a question, record replies and decisions, edit the brief and checklist, export, save, reopen, address every item, save and reopen again |
| `files` | Opens the sample projects, refuses 11 damaged or hostile files, and asks before replacing unsaved work |
| `api` | Scripted complete, partial, failed and empty answers |
| `keyboard` | The main path with the keyboard only, with a visible focus at every stop |
| `layout` | Every part at 1440, 1024, 768, 390 and 320 px: sideways scrolling, cut-off elements, contrast and target size |
| `print` | Makes real A4 PDFs in `results/` and reads their text back. Needs `pdftotext`, else the text checks are skipped and reported as notes |

Clicks are real, so a check fails if something covers the button. `server.mjs` takes the content
security policy from `backend/app/web.py`.

The browsers run without a window on a desktop computer. That does not cover real phones, touch,
Safari, screen readers or paper. CI does not run these checks.
