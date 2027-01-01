# Project files

"Save project" downloads everything on screen as one JSON file. "Open project file" restores it.
There is no account, database or browser storage, so the file is the only copy.

**The file contains the client's original request, and every recorded reply, decision and edit, as
plain text.** It is not encrypted. It contains no API key, setting or local path.

Two examples, both made from the saved example: [partially resolved](sample-projects/partially-resolved.json)
and [fully addressed](sample-projects/fully-addressed.json). Every client reply in them is made up, and
marked as such. A test rebuilds the second from the first.

## Format, version 1

| Field | Content |
| --- | --- |
| `format`, `version` | `"briefready-project"` and `1`. Any other version is refused |
| `saved_at`, `warning` | Time of saving, and the privacy warning. For readers only |
| `origin` | `live-analysis`, `saved-example` or `project-file`. A claim by the file, not proof |
| `analysis` | The analysis response exactly as in [CONTRACTS.md](CONTRACTS.md), with the original request and quotes |
| `work.title` | The project title as written by the user, up to 200 characters, or null for the generated one. Optional: earlier files lack it, which means null |
| `work.reviewed` | IDs of the items marked as reviewed |
| `work.questions` | Edited or added question texts: `topicId`, `text`. Original texts are in `analysis` |
| `work.replies` | `id`, `topicId`, `text`, and `sample`: true for made-up replies of the saved example |
| `work.decisions` | `id`, `requirementIds`, `outcome`, `text`, `condition`, `basis` (the replies as they read at that time), `reopenedFrom` |
| `work.history` | Every step in order: recorded, changed, reopened or deleted, with the content after it |
| `work.drafts` | Decision forms that were not finished |
| `work.nextReply`, `work.nextDecision` | Next free numbers, so that no ID is used twice |
| `work.brief`, `work.checklist` | The working copies: `key`, `group`, `text`, `original`, `requirementIds`, `done`, and for some lines `decisionId`, `removed`, `accepted` |

A topic is a question (`Q-001`), or an open item without a question (`REQ-009`). Open items have no
list of their own, because they follow from `analysis` and `decisions`.

## What is checked when a file is opened

A file is untrusted. [project.ts](../frontend/src/lib/project.ts) copies known fields into new
objects and refuses the whole file if anything is off:

- Size (2 MB, checked before reading), JSON, format, version, unknown or absent fields, text
  lengths and list lengths. Unknown names include `__proto__` and `constructor`.
- Every ID and every reference.
- Every quote and its position, against the request text in the file.
- The rules of the analysis contract. The brief and checklist must follow from the requirements,
  and a line can only appear as generated if the analysis in the file generates it.

A refused or cancelled file changes nothing on screen. The app asks before it replaces unsaved work,
a live analysis or your own text. File content is shown as plain text, and opening a file sends no
request. Analyzing its text again is a separate step with the usual consent.

## Compatibility

- **Older files open.** The first version of this format had no `work.title`. Such a file opens with
  the generated title. Tests open files that the earlier app wrote.
- **Newer files do not open in the earlier app** (commit `e3c68cf`, never deployed). It refuses the
  unknown field `work.title`, even if it is null, and keeps the work on screen.
- **Any other version number is refused**, as is a file without one. The message names the version this
  app reads, and unsaved work stays. There is no conversion between versions.
- **The format is strict.** A field this app does not know makes the file invalid, so files edited by
  hand or by other tools may be refused.
- **The sample label can be lost.** It depends on the copy built into the app. If a later version ships
  another example, older files of this one open as ordinary project files.

The [browser checks](../browser-tests/README.md) save and reopen projects in Chrome and Firefox, and try
11 files that must be refused.

## What the checks do not show

A valid file can still be forged. The checks do not show who made it, whether Gemini really
produced its analysis, whether the client wrote the replies, or whether anything in it is right. An
opened project is therefore always labelled "Opened from a project file — not a fresh analysis".

The label "Saved example" does not depend on the file's claim. It appears only if the analysis
equals the copy built into the app. If a file makes that claim and differs, the app says so.
A sample reply that someone rewords and marks as real cannot be recognized.

**BriefReady does not judge whether a reply supports the decision recorded on it.** Someone can record
"iPhone and Android" on the reply "Not sure yet". Both are shown together and the decision is labelled
"not verified", but there is no warning about the mismatch. A test keeps this case on record.
