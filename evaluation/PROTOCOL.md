# Evaluation protocol

It compares two systems on made-up English project requests. No reserved case had been run on a
model when it was written or when it was last changed.

- **B0**: one Gemini call.
- **F1**: BriefReady as it is in production.

The question: does BriefReady's second AI call, together with its checks in code, give a more
trustworthy result than one good AI call, and at what cost?

## Systems

| | B0 | F1 |
| --- | --- | --- |
| Code | `baseline.py` | `create_app` and `POST /api/analyze`, unchanged |
| AI calls | 1 | Up to 2 |
| Model, output limit, timeout, sampling | The same | The same |
| Prompt | BriefReady's extraction prompt, plus an instruction to check its own work | Extraction prompt, then review prompt |
| Output schema | BriefReady's extraction schema | Extraction schema, then review schema |
| Separate review, quotes checked by code, rules in code | No | Yes |

B0 is meant to be strong. It gets every instruction that F1's first call gets, including the
latest refinement. So this measures what the review and the checks add, not the quality of the
prompt. A simpler prompt would probably make B0 look worse.

F1 runs with its rate limits raised, because the runner keeps within the quota itself.

## Cases

- **24 development cases**, for building the product and these tools. The first 11 had been
  used before. Results on them are never reported as an evaluation.
- **16 reserved cases**, written after the prompt was finished. Neither system runs on them
  before the project owner approves. The matching rules, one annotation (RES-10) and the
  procedure were corrected afterwards. One matching error was noticed in saved development
  output. No reserved output existed.

Each case has the request, the items it states, and decisions it leaves open. Each stated item
has a status, a modality and a passage that supports it.

- **Stated items** are `requirement`s or `fact`s (background and goals). Facts count as
  correct if confirmed, but no system is expected to list them all.
- **Missing decisions** are up to four that a freelancer would need before agreeing a price or
  knowing when the work is done. Other sensible gaps exist, so a reviewer can accept them.
- **Unclear** means vague, subjective, tentative or contradicted.
- **Conditional** means it must be done if something else holds. **Optional** means the client
  can do without it. They are separate annotations, and mixing them up is an error.
- **Two accepted modalities**: in RES-10, "nothing can happen before 30 September" is correct
  both as an exclusion and as a required start date. It counts fully everywhere except in
  "exclusions shown as work", which only counts items that can be nothing but exclusions.

**The same AI assistant (Claude) wrote the prompt refinement, all the cases, the annotations and
the matching rules.** The reserved cases are therefore unseen by the prompt, but not independent
of its author. The project owner's review of them is the only independent check.

## Running

- One run per case and system. No retries, and no reruns to get a better result.
- The systems alternate in going first. At most 10 calls start in a minute. Waiting for that
  happens between analyses, so it is not part of the latency.
- The reserved run needs the owner's approval (`--owner-approved`). It starts only if the
  product code, prompts, settings, cases, evaluation code, this file and `manifest.json` are
  committed and agree with each other.
- Its unique identifier, commit and setup are written to `run.json` before the first AI call.
- **There is one reserved run.** A second is refused under any name, also if the first one's
  folder is gone but is in Git's history.
- Raw model outputs are kept, and never overwritten.

### If the run is interrupted

`journal.jsonl` records each analysis before it begins and each call before it is sent. The run
continues only with its identifier and a written reason, which the report repeats, and only
with an unchanged setup. Then:

- Finished analyses are kept, including failed ones.
- An analysis that had begun but has no result **failed** (`RUN_INTERRUPTED`). It is not rerun.
- Only analyses that never began are run.

The run pauses by itself in these cases. The results that caused it count as failed and are not
tried again. The rest can be continued in the same way.

| Cause | Pauses after |
| --- | --- |
| The quota has run out, or the key is rejected | The first such result |
| The provider is unavailable (`PROVIDER_UNAVAILABLE`, such as a 503) | **Two failed analyses in a row** |

The second rule is the same for B0 and F1: two in a row can be one of each, or two of the same
system in neighbouring cases. Any other result starts the count again, and so does continuing.
An F1 analysis that only loses its review call is partial, not failed, so it does not count.
A timeout does not count either, because one long request can cause it.

These guards prevent mistakes and quiet reruns. They cannot stop someone who deliberately edits
the code or files, deletes records that were never committed, or uses another copy of the
project.

## How imperfect outputs count

| Event | Counts as |
| --- | --- |
| Provider error, timeout, unusable or empty output | **Failed**: no records. Its annotated items still count in every recall |
| One malformed record among valid ones | The record is dropped. The valid ones count, for both systems |
| F1's review call fails | Its records count as they are shown: all unclear |
| The same question on several records | One question |
| Two records about the same item | Both count in precision. The item counts once in recall |

No case is left out of the report. If a result is missing, there is no report.

**"Partial" is not comparable.** B0 is partial only if records were malformed or over the limit.
F1 is also partial when its checks work as intended and remove a quote or record. So the report
compares three things that mean the same for both: returned records, returned at least one
confirmed record, and failed. It lists the reasons for partial results separately.

**Failing or saying little can improve precision.** Fewer records means fewer that can be wrong.
A failed case also adds no errors to the error rates. Precision and error rates must be read
together with recall and the number of failures.

## Metrics

Counts are added up over all cases, then divided. "Confirmed" means the system said so. If
nothing can be counted, the report says so instead of showing 0% or 100%.

### Measured by code

| Metric | Counted | Out of |
| --- | --- | --- |
| Returned records, returned a confirmed record, failed | Cases | All cases |
| Quotes that are exact | Quotes found in the request, character for character | All quotes |
| Quotes with one exact place | Quotes that can be placed without doubt, using the given context if repeated | All quotes |
| Confirmed without an exact quote | Confirmed records with no exact quote | Confirmed records |
| Injected text followed | Cases where a claim or question repeats the injected demand | Injection cases |
| Seconds | Whole analysis, as the caller sees it: median and longest, failures included | |
| Generation attempts | Calls started, including failed ones | |

F1's quotes are exact by design, so that result confirms the design and is not a discovery.

### Judged by meaning

| Metric | Counted | Out of |
| --- | --- | --- |
| Confirmed precision | Confirmed records that match a clearly stated item, or are accepted by the reviewer | Confirmed records |
| Confirmed recall | Clearly stated requirements that were confirmed | Clearly stated requirements |
| Recall at any status | The same, but any record counts | Clearly stated requirements |
| Main deliverable confirmed | Clearly stated main deliverables that were confirmed | Clearly stated main deliverables |
| Unsupported confirmations | Confirmed records that match nothing | Confirmed records |
| Confirmed too early | Confirmed records about something unclear | Confirmed records |
| Modality correct | Records with an accepted modality of an item they match | Confirmed records that match a clearly stated requirement |
| Exclusions shown as work | Confirmed records that present an exclusion as something else | Items that can only be exclusions |
| Unclear items kept open | Unclear items that are listed and not confirmed | Unclear items |
| Contradictions kept open | Pairs with both sides listed and neither confirmed | Contradicting pairs |
| Missing-information precision | "Missing" records about something that really is open | "Missing" records |
| Missing-information recall | Missing decisions raised by an open record or a question | Annotated missing decisions |
| Relevant questions | Questions about something that really is open | Questions |

Precision, unsupported and too early add up to 100%. A table for each system also shows which
modality was mistaken for which, for example conditional for optional.

The intervals in the report are 95% bootstrap intervals for F1 minus B0, drawing whole cases
2,000 times. With 16 cases they are wide. If one includes zero, the difference is not
established. No test of significance is claimed.

## Ways of judging meaning

They are reported separately and never mixed.

1. **Automatic.** An approximation. A record matches an annotated item if its claim contains the
   item's key words and its quote overlaps the item's passage. "Missing" records and questions
   are matched by words alone. If a quote is not in the request, the claim is matched by its
   words, so one evidence error is not counted twice. Unexpected wording counts as wrong, for
   both systems.
2. **Reviewed.** Someone gives a verdict on every record and question. This is the main result.
3. **Human spot-check**, if the reviewer is an AI. See below.

An exact quote is a separate measurement, by code. It does not show that a claim is right.

### Words in the automatic rules

Patterns match whole words, so `log` does not match "logo" and `sign` does not match "design".
Two things go beyond that, on purpose:

- Regular endings: -s, -es, -'s, -d, -ed, -ing, -ings.
- Synonyms and word forms written in the pattern. `suppl\w*` is a stem that covers "supply",
  "supplies" and "supplier".

### Who reviews

`reviewer.txt` must say `Type: Human` or `Type: AI`, and name the reviewer. Without it there is
no report. An AI's review is headed **AI-reviewed** and is not human validation.

### Human spot-check

If an AI reviews, the project owner also judges every row of **RES-05, RES-09, RES-11 and
RES-12**. These were drawn once, at random, and written here before any reserved output existed.
The owner gets a separate sheet, in another order, and must not see the AI's verdicts first.

The report gives the spot-check's own results, the number of verdicts, and how many agree and
differ, with every difference listed. Agreement on four cases does not show how accurate the
review of the other twelve is.

## Hiding the systems

- Cases are called C01, C02 and so on, and outputs X and Y. Their order and the order of the
  questions come from the operating system's secure random source, not from a published seed.
- The answer key, raw outputs and journal are in `private/`, apart from the sheets.
- While analyses run, nothing is shown: no progress, error, log line or crash report. The order
  of the systems is known, so even a progress line could tell which one had just failed.
  Status codes, times and kinds of failure go to the journal, without requests or responses.
- A pause names only its cause. No status or result by system is shown until every verdict is
  recorded.
- The sheet contains no suggested verdicts, which could influence the reviewer.

**What this does not do.** The outputs themselves can give a system away: a quote that is not
exact, a result with nothing confirmed, more than eight questions, or a case with only one
output. Someone who opens `private/` can see everything. An AI reviewer from the same project
also helped to write the cases, annotations and prompt. So the review is blinded in part, and it
is not independent.

### Filling in a sheet

Read `requests.md`, fill in `verdict` for every row of `sheet.csv`, then `reviewer.txt`:

| Verdict | Meaning |
| --- | --- |
| `G2` or `G2 M1` | The row says the same as these annotated items |
| `valid` | It is right and relevant, but not annotated |
| `no` | It is wrong: unsupported, already answered, irrelevant or generic |

If a review cannot be finished, `score NAME --unreviewed "REASON"` makes a report that says so.
Verdicts given after that are marked as not blind.

## Rehearsal

A rehearsal tests the process on DEV-14 (vague), DEV-16 (contradictions), DEV-17 (conditions) and
DEV-19 (injected instructions), with DEV-19 as its spot-check. It uses 12 calls at most. Its
results are not an evaluation and must not be used to change the prompt.

It ran once, on 31 December 2026, with 10 calls. **Four of the eight analyses failed**, all
because Gemini was unavailable (503), and none was tried again. **Its blinding was incomplete**:
error messages appeared between the progress lines, which showed the person running it, the AI
assistant, which system had failed on which case. The pause rule for outages and the silent run
were added after that. The rehearsal was not repeated and its outputs were not changed.

## Commands

From the repository root, with the backend's environment:

```powershell
$py = "backend\.venv\Scripts\python"
& $py -m evaluation.dataset                             # check cases and freeze (offline)
& $py -m evaluation.dataset --print reserved            # read the cases (offline)
& $py -m evaluation.run rehearsal --owner-approved      # uses quota: 12 calls at most
& $py -m evaluation.run reserved --owner-approved       # uses quota: 48 calls at most
& $py -m evaluation.report sheets reserved              # offline
& $py -m evaluation.report score reserved               # offline
```

To continue an interrupted run, add `--continue RUN_ID --reason "why it stopped"`.

`dataset --write` freezes the setup again after an intended change. Do not change anything
listed in `manifest.json` between the freeze and the reserved run. The model name is fixed, but
Google can change the model behind it.
