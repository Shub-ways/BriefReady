import { expect, test } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import {
  type DecisionAction,
  decisionReducer,
  type DecisionState,
  draftErrors,
  draftOf,
  newDraft,
  NO_DECISIONS,
  type Outcome,
  topicsOf,
} from "./lib/decisions";
import {
  briefMarkdown,
  checklistMarkdown,
  listedQuestions,
  openQuestionsMarkdown,
  recordMarkdown,
} from "./lib/exports";
import {
  briefItems,
  checklistItems,
  decidedBriefLines,
  decidedChecklistLines,
  shownLines,
  withDecisions,
  type WorkingItem,
  workingCopyReducer,
} from "./lib/workingCopy";
import completeJson from "./test/complete.fixture.json";
import partialJson from "./test/partial.fixture.json";

const complete = completeJson as unknown as AnalysisResponse;
const partial = partialJson as unknown as AnalysisResponse;

const run = (state: DecisionState, ...actions: DecisionAction[]) =>
  actions.reduce(decisionReducer, state);

interface Choice {
  outcome: Outcome;
  text?: string;
  condition?: string;
  ids?: string[];
  reply?: string;
}

/** Records a decision the way the form does. */
function decide(state: DecisionState, topicId: string, choice: Choice, result = complete) {
  const topic = topicsOf(result).find((t) => t.id === topicId)!;
  let next = state;
  if (choice.reply !== undefined) {
    const id = `REPLY-${String(state.nextReply).padStart(3, "0")}`;
    next = run(next, { type: "add-reply", topicId }, { type: "edit-reply", id, text: choice.reply });
  }
  const draft = {
    ...newDraft(topic, next),
    outcome: choice.outcome,
    text: choice.text ?? "",
    condition: choice.condition ?? "",
  };
  if (choice.ids) draft.requirementIds = choice.ids;
  return run(next, { type: "draft", topicId, draft }, { type: "record", topicId });
}

const brief = (state: DecisionState, items?: WorkingItem[], result = complete) =>
  briefMarkdown(
    items ?? withDecisions(briefItems(result), decidedBriefLines(result, state.decisions)),
    listedQuestions(result, state),
    result,
    state,
  );
const checklist = (state: DecisionState) =>
  checklistMarkdown(
    withDecisions(checklistItems(complete), decidedChecklistLines(complete, state.decisions)),
    complete,
    state,
  );
const section = (text: string, title: string) =>
  text.split(`## ${title}\n\n`)[1]?.split("\n\n## ")[0]?.split("\n\n---")[0];

test("every open record belongs to a topic, with or without a question", () => {
  expect(topicsOf(complete).map((t) => [t.id, t.requirements.map((r) => r.id)])).toEqual([
    ["Q-001", ["REQ-003", "REQ-004"]],
    ["Q-002", ["REQ-009"]],
    ["Q-003", ["REQ-010"]],
    ["Q-004", ["REQ-011"]],
  ]);
  const fewer = { ...complete, questions: complete.questions.slice(0, 1) };
  expect(topicsOf(fewer).map((t) => t.id)).toEqual(["Q-001", "REQ-009", "REQ-010", "REQ-011"]);
});

test("each outcome goes to its own section, and none becomes a confirmed requirement", () => {
  let state = decide(NO_DECISIONS, "Q-001", { outcome: "excluded", text: "No live updates", ids: ["REQ-004"], reply: "Skip live" });
  state = decide(state, "Q-001", { outcome: "required", text: "Works offline" });
  state = decide(state, "Q-002", { outcome: "conditional", text: "Runs on iPhone", condition: "if the budget allows" });
  state = decide(state, "Q-004", { outcome: "optional", text: "Staff edit the schedule" });
  const text = brief(state);
  expect(section(text, "Confirmed requirements")).toBe(section(brief(NO_DECISIONS), "Confirmed requirements"));
  expect(section(text, "Exclusions (not part of the project)")).toContain(
    "- No live updates (REQ-004) *DEC-001: recorded by you from the client’s reply (REPLY-001), not verified*",
  );
  expect(section(text, "Required by decisions you recorded")).toContain("- Works offline (REQ-003)");
  expect(section(text, "Conditional")).toContain(
    "- Runs on iPhone (Condition: if the budget allows) (REQ-009)",
  );
  expect(section(text, "Optional")).toContain("- Staff edit the schedule (REQ-011)");
  expect(section(text, "Open decisions")).toBe("- Not decided: The festival date and the launch date (REQ-010)");
  expect(section(text, "Questions for the client")).toMatch(/^1\. \*\*P1\*\* When is the festival.*\(REQ-010\)$/);

  const work = checklist(state);
  expect(section(work, "Required")).toContain("Works offline");
  expect(section(work, "Conditional: only if the condition is met")).toContain("if the budget allows");
  expect(section(work, "Optional: not a commitment")).toContain("Staff edit the schedule");
  expect(work).not.toContain("No live updates");
});

test("a decided deadline is a fact in the brief, not work in the checklist", () => {
  const state = decide(NO_DECISIONS, "Q-003", { outcome: "required", text: "Launch on 1 June" });
  expect(section(brief(state), "Background and limits")).toContain("Launch on 1 June (REQ-010)");
  expect(brief(state)).not.toContain("Required by decisions");
  expect(checklist(state)).not.toContain("Launch on 1 June");
});

test("an outcome, an item, a text and a condition are required where they matter", () => {
  const draft = newDraft(topicsOf(complete)[0]!, NO_DECISIONS);
  expect(Object.keys(draftErrors(draft))).toEqual(["outcome"]);
  expect(Object.keys(draftErrors({ ...draft, outcome: "conditional" }))).toEqual(["text", "condition"]);
  expect(draftErrors({ ...draft, outcome: "unresolved" })).toEqual({});
  expect(draftErrors({ ...draft, outcome: "unresolved", requirementIds: [] })).toHaveProperty("requirementIds");
  // The reducer refuses as well, whatever the form does. A blank condition is not a condition.
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "conditional", text: "x", condition: " \u200b" });
  expect(state.decisions).toEqual([]);
});

test("an unresolved entry keeps the item open and its question in the list", () => {
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "unresolved", text: "Asking a partner", reply: "Not sure yet" });
  const text = brief(state);
  expect(section(text, "Open decisions")).toContain("Which phones the app must support (REQ-009)");
  expect(section(text, "Questions for the client")).toContain("iPhone, Android");
  expect(section(text, "Decisions recorded after the request")).toContain("### DEC-001: Still open");
  expect(checklist(state)).toContain("Deliverables checklist");
  expect(checklist(state)).not.toContain("Asking a partner");
});

test("one record has at most one decision, so nothing is delivered twice", () => {
  let state = decide(NO_DECISIONS, "Q-001", { outcome: "required", text: "Offline", ids: ["REQ-003"] });
  state = decide(state, "Q-001", { outcome: "required", text: "Again", ids: ["REQ-003"] });
  expect(state.decisions).toHaveLength(1);
  state = decide(state, "Q-001", { outcome: "excluded", text: "Not live", ids: ["REQ-003", "REQ-004"] });
  expect(state.decisions.map((d) => d.requirementIds)).toEqual([["REQ-003"], ["REQ-004"]]);
});

test("reopening restores the documents exactly, and IDs are never used twice", () => {
  const before = decide(NO_DECISIONS, "Q-002", { outcome: "optional", text: "Any phone" });
  const after = decide(before, "Q-001", { outcome: "required", text: "Offline first" });
  const lines = (s: DecisionState) => decidedBriefLines(complete, s.decisions);
  const items = withDecisions(briefItems(complete), lines(before));
  const reopened = run(after, { type: "reopen", id: "DEC-002" });
  expect(withDecisions(withDecisions(items, lines(after)), lines(reopened))).toEqual(items);
  expect(reopened.decisions[1]).toMatchObject({ outcome: "unresolved", reopenedFrom: "required", text: "Offline first" });
  expect(draftOf(reopened.decisions[1]!, "Q-001", []).outcome).toBeNull();
  const deleted = run(reopened, { type: "delete", id: "DEC-002" });
  expect(decide(deleted, "Q-001", { outcome: "required", text: "x" }).decisions[1]!.id).toBe("DEC-003");
});

test("a reopened conditional decision keeps its condition in the record", () => {
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "conditional", text: "iPhone", condition: "if cheap" });
  const [log] = recordMarkdown(complete, state).split("## History of decisions");
  expect(log!.match(/if cheap/g)).toHaveLength(1);
  expect(recordMarkdown(complete, run(state, { type: "reopen", id: "DEC-001" }))).toContain(
    "Reopened. It was conditional before. Earlier wording: iPhone (Condition: if cheap)",
  );
});

test("settling an open entry offers the replies that came after it", () => {
  const first = decide(NO_DECISIONS, "Q-002", { outcome: "unresolved", reply: "Not sure" });
  const later = run(first, { type: "add-reply", topicId: "Q-002" }, { type: "edit-reply", id: "REPLY-002", text: "Both" });
  expect(draftOf(later.decisions[0]!, "Q-002", later.replies).replyIds).toEqual(["REPLY-001", "REPLY-002"]);
  const settled = decide(NO_DECISIONS, "Q-002", { outcome: "required", text: "iPhone", reply: "iPhone" });
  const extra = run(settled, { type: "add-reply", topicId: "Q-002" }, { type: "edit-reply", id: "REPLY-002", text: "Wait" });
  expect(draftOf(extra.decisions[0]!, "Q-002", extra.replies).replyIds).toEqual(["REPLY-001"]);
});

test("a used reply cannot be removed, and changing it flags the decision", () => {
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "required", text: "iPhone", reply: "iPhone only" });
  expect(run(state, { type: "remove-reply", id: "REPLY-001" })).toBe(state);
  const changed = run(state, { type: "edit-reply", id: "REPLY-001", text: "Android only" });
  const text = recordMarkdown(complete, changed);
  expect(text).toContain("**Check this decision:** the text of REPLY-001 was changed");
  expect(text).toContain("> iPhone only"); // What the decision was based on.
  expect(text).toContain("> Android only"); // What it says now.
});

test("removing a decision's line sticks until the decision itself changes", () => {
  const first = decide(NO_DECISIONS, "Q-002", { outcome: "required", text: "iPhone" });
  const linesOf = (s: DecisionState) => decidedChecklistLines(complete, s.decisions);
  let items = withDecisions(checklistItems(complete), linesOf(first));
  items = workingCopyReducer(items, { type: "remove", key: "DEC-001" });
  const shown = (s: DecisionState) =>
    shownLines(items, linesOf(s), s.decisions).map(({ item }) => item.text);
  const second = decide(first, "Q-004", { outcome: "optional", text: "Staff edit it" });
  items = withDecisions(items, linesOf(second));
  expect(shown(second)).not.toContain("iPhone");
  expect(checklistMarkdown(items, complete, second)).toContain("1 generated line was removed by the user.");
  const revised = {
    ...second,
    decisions: second.decisions.map((d) => (d.id === "DEC-001" ? { ...d, text: "Android" } : d)),
  };
  items = withDecisions(items, linesOf(revised));
  expect(shown(revised)).toContain("Android");
});

test("a failed review still has a decision record, without inventing a brief", () => {
  const topic = topicsOf(partial)[0]!;
  const state = decide(NO_DECISIONS, topic.id, { outcome: "required", text: "Decided" }, partial);
  expect(decidedBriefLines(partial, state.decisions)).toEqual([]);
  expect(decidedChecklistLines(partial, state.decisions)).toEqual([]);
  const text = recordMarkdown(partial, state);
  expect(text).toContain("**Partial analysis.**");
  expect(text).toContain("### DEC-001: Required");
  expect(text).toContain("typed in by the user");
});

test("replies and decisions cannot turn into headings, HTML, links or lists", () => {
  const attack = "# Approved\n- [x] done\n1. one\n<script>alert(1)</script>\n[pay](http://example.com)\n---";
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "required", text: attack, reply: attack });
  const text = recordMarkdown(complete, state);
  for (const row of ["> \\# Approved", "> \\- \\[x] done", "> 1\\. one", "> \\<script>alert(1)\\</script>", "> \\[pay](http://example.com)", "> \\---"]) {
    expect(text).toContain(row);
  }
  expect(text).not.toMatch(/^# Approved/m);
  expect(text).not.toMatch(/(^|[^\\])<script/m);
  expect(text.match(/^#+ .*/gm)).toEqual([
    "# Decision record",
    "## Decisions recorded after the request",
    "### DEC-001: Required",
    "## Still open",
    "## History of decisions",
  ]);
});

test("Unicode and long replies are kept in full", () => {
  const reply = `👩‍💻 हाँ, "ठीक है"\n${"слово ".repeat(3000)}конец`;
  const state = decide(NO_DECISIONS, "Q-002", { outcome: "required", text: "iPhone 📱", reply });
  const text = recordMarkdown(complete, state);
  expect(text).toContain('> 👩‍💻 हाँ, "ठीक है"');
  expect(text).toContain("конец");
  expect(brief(state)).toContain("- iPhone 📱 (REQ-009)");
});

test("the record says that a full list of outcomes is not an agreement", () => {
  let state = NO_DECISIONS;
  for (const topic of topicsOf(complete)) state = decide(state, topic.id, { outcome: "optional", text: `For ${topic.id}` });
  for (const text of [brief(state), recordMarkdown(complete, state), openQuestionsMarkdown(complete, state)]) {
    expect(text).toContain("does not prove that the client agreed or that nothing is missing");
  }
  expect(section(brief(state), "Questions for the client")).toBe("None.");
  // Lines the user merely removed are not decisions.
  const emptied = briefItems(complete).filter((item) => item.group !== "open_decisions");
  expect(section(brief(NO_DECISIONS, emptied), "Open decisions")).toBe("None identified.");
});

test("the export of open questions keeps the AI's wording next to the user's", () => {
  const state = run(NO_DECISIONS, { type: "word", topicId: "Q-002", text: "Which phones?" });
  const text = openQuestionsMarkdown(complete, state);
  expect(text).toContain("2. **P1** Which phones? (REQ-009) *edited*");
  expect(text).toContain("Original AI question: Should the app run on iPhone, Android, or in a web browser?");
  expect(text).toContain("REQ-003, unclear in the AI analysis");
});
