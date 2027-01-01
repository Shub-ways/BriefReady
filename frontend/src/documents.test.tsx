// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { type Draft, topicsOf, topicState } from "./lib/decisions";
import { EXAMPLE, EXAMPLE_LABEL } from "./lib/example";
import { briefMarkdown, checklistMarkdown, listedQuestions, openQuestionsMarkdown, recordMarkdown } from "./lib/exports";
import { FILE_LABEL, LIVE, type Origin, SAVED_EXAMPLE } from "./lib/origin";
import { projectText } from "./lib/project";
import { PrintDocument } from "./components/PrintDocument";
import type { AnalysisResponse } from "./contracts/generated";
import { titleOf } from "./lib/requirements";
import { decidedBriefLines, decidedChecklistLines, shownLines } from "./lib/workingCopy";
import { complete, goTo, mockApi, open, openResult, partial, setUpDom, type User } from "./test/app";
import { decide, newProject } from "./test/project";

setUpDom();

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const paper = () => document.querySelector(".paper")!.textContent!;
const titleBox = () => screen.getByLabelText<HTMLTextAreaElement>("Project title");
const noServer = () => mockApi(() => Promise.reject(new TypeError("blocked")));

function catchDownloads() {
  const files: { name: string; blob: Blob }[] = [];
  let last: Blob;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    last = blob as Blob;
    return "blob:test";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    files.push({ name: this.download, blob: last });
  });
  return files;
}

async function openFile(user: User, text: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await user.upload(input, new File([text], "p.json", { type: "application/json" }));
  await screen.findByRole("tablist");
}

function decided(change: Partial<Draft>) {
  const topicId = complete.questions[0]!.id;
  const draft: Draft = {
    decisionId: null, requirementIds: [...complete.questions[0]!.requirement_ids], outcome: "required",
    text: "Both phones", condition: "", replyIds: [], ...change,
  };
  return decide(decide(newProject(complete), { type: "draft", topicId, draft }), { type: "record", topicId });
}

test("the start page shows real example data, marked as not live", () => {
  noServer();
  open();
  const preview = screen.getByRole("figure");
  expect(preview.textContent).toContain("From the saved example. Not a live analysis.");
  expect(preview.textContent).toContain(EXAMPLE.original_text);
  const record = EXAMPLE.requirements.find((r) => r.id === "REQ-002")!;
  expect(preview.textContent).toContain(record.claim);
  expect(preview.querySelector("mark")!.textContent).toBe(
    record.status === "missing" ? "" : record.evidence[0].quote,
  );
  const names = within(screen.getByRole("group", { name: "Ways to start" })).getAllByRole("button");
  expect(names.map((b) => b.textContent!.trim())).toEqual([
    "Paste a client request", "Explore the saved example", "Open project file",
  ]);
});

test("the steps show the AI count and the open decisions apart", async () => {
  const user = open();
  mockApi(() => Promise.reject(new TypeError("blocked")));
  await openFile(user, projectText(decided({}), ""));
  const open_ = complete.requirements.filter((r) => r.status !== "confirmed").length;
  const settled = complete.questions[0]!.requirement_ids.length;
  const names = screen.getAllByRole("tab").map((t) => t.textContent);
  expect(names).toEqual([
    `Understand ${complete.requirements.length} AI findings`,
    `Decide ${open_ - settled} of ${open_} still open`,
    "Deliver Your documents",
  ]);
});

test("each state of a question has its own name", () => {
  const first = topicsOf(complete)[0]!;
  const empty = newProject(complete);
  const state = (p: typeof empty) => topicState(first, p.work.record);
  expect(state(empty)).toBe("unanswered");
  const added = decide(empty, { type: "add-reply", topicId: first.id });
  expect(state(added)).toBe("unanswered"); // An empty box is not an answer.
  expect(state(decide(added, { type: "edit-reply", id: "REPLY-001", text: "Maybe" }))).toBe("answered");
  expect(state(decided({ outcome: "unresolved" }))).toBe("incomplete");
  expect(state(decided({}))).toBe("decided");
  expect(state(decided({ outcome: "conditional", condition: "if cheap" }))).toBe("conditional");
  expect(state(decide(decided({}), { type: "reopen", id: "DEC-001" }))).toBe("reopened");

  const shared = topicsOf(EXAMPLE)[0]!;
  let p = newProject(EXAMPLE);
  const draft: Draft = {
    decisionId: null, requirementIds: [shared.requirements[0]!.id], outcome: "required",
    text: "Offline", condition: "", replyIds: [],
  };
  p = decide(decide(p, { type: "draft", topicId: shared.id, draft }), { type: "record", topicId: shared.id });
  expect(topicState(shared, p.work.record)).toBe("partly");
});

test("a project title is the user's own, in every document and in the project file", async () => {
  const files = catchDownloads();
  const user = await openResult(complete, "Brief");
  const generated = titleBox().value;
  await user.clear(titleBox());
  await user.type(titleBox(), "Festival guide");
  expect(screen.getByRole("heading", { level: 1, name: "Festival guide" })).toBeTruthy();
  expect(screen.getAllByText("Title written by you")).toHaveLength(2); // Header and document.
  expect(paper()).toContain("and the title, was written by the preparer");
  await user.click(button("Download .md"));
  expect(await files[0]!.blob.text()).toContain("**Project:** Festival guide *(title written by the user)*");
  await goTo(user, "Checklist");
  expect(titleBox().value).toBe("Festival guide");

  await user.click(button("Save project"));
  await user.click(button("Download project file"));
  const saved = await files.at(-1)!.blob.text();
  await user.click(button("Restore the generated title"));
  expect(titleBox().value).toBe(generated);
  await openFile(user, saved);
  expect(screen.getByRole("heading", { level: 1, name: "Festival guide" })).toBeTruthy();
});

test("every document can be downloaded from one list", async () => {
  const files = catchDownloads();
  const user = await openResult(complete, "Exports");
  for (const name of ["Project brief", "Deliverables checklist", "Decision record", "Open questions"]) {
    await user.click(button(`Download .md: ${name}`));
  }
  expect(files.map((f) => f.name)).toEqual([
    "briefready-brief.md", "briefready-checklist.md",
    "briefready-decision-record.md", "briefready-open-questions.md",
  ]);
  await user.click(button("Save: Project file"));
  expect(files).toHaveLength(4); // The warning about client text comes first.
  expect(button("Download project file")).toBeTruthy();
});

test("a partial result offers no brief, and keeps its warning on every step", async () => {
  const user = await openResult(partial);
  for (const part of ["Requirements", "Questions", "Brief", "Checklist", "Exports"]) {
    await goTo(user, part);
    expect(screen.getByText("Treat everything here as unconfirmed.")).toBeTruthy();
  }
  expect(button("Download .md: Project brief")).toHaveProperty("disabled", true);
  expect(button("Download .md: Decision record")).toHaveProperty("disabled", false);
});

test("a requirement opened from elsewhere leads back", async () => {
  const user = await openResult(complete, "Questions");
  const { id, requirement_ids: [first] } = complete.questions[0]!;
  const topic = document.getElementById(`topic-${id}`)!;
  await user.click(within(topic).getByRole("button", { name: new RegExp(`^${first}`) }));
  await user.click(button(`Back to question ${id}`));
  expect(screen.getByRole("tab", { name: /^Decide/ }).getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(document.getElementById(`topic-${id}`));
});

test("the printed brief names what is open, missing and recorded", async () => {
  const user = await openResult(EXAMPLE, "Brief");
  expect(paper()).toContain("Still to be decided: 6 points");
  expect(paper()).toContain("The analysis did not find a confirmed objective.");
  expect(paper()).toContain("Nothing is listed for: conditional work, optional work, exclusions.");
  for (const r of EXAMPLE.requirements) expect(paper()).toContain(r.claim);

  // Taking an open point out of the document does not hide it.
  for (const line of screen.getAllByRole("button", { name: /^Remove: (Unclear|Not decided)/ })) {
    await user.click(line);
  }
  expect(paper()).toMatch(/Removed from this document by the preparer, but still without an outcome: REQ-002/);
  expect(paper()).toContain("Generated lines the preparer removed: 6.");

  await user.selectOptions(screen.getByLabelText("In print and PDF"), "Document only");
  expect(paper()).not.toContain("Sources in the original request");
  expect(paper()).toContain("Still to be decided: 6 points");
  expect(paper()).toContain("may have misread or missed requirements");
});

test("the printed brief warns about lines that still need a choice", async () => {
  const project = decided({});
  noServer();
  const user = open();
  await openFile(user, projectText(project, ""));
  await goTo(user, "Brief");
  expect(paper()).toContain(`${FILE_LABEL}.`);
  expect(paper()).toContain("Recorded by the preparer");
  expect(paper()).toContain("does not prove that the client agreed");
  expect(paper()).not.toContain("Not ready to send");
  await user.type(screen.getByDisplayValue("Both phones"), " and tablets");
  await goTo(user, "Questions");
  await user.click(button("Reopen DEC-001"));
  await goTo(user, "Brief");
  expect(paper()).toContain("Not ready to send. Lines that still need a choice: 1.");
  expect(paper()).toContain("Check before sending: DEC-001 no longer supports this line.");
});

test("the printed example and checklist keep their labels", async () => {
  noServer();
  const user = open();
  await user.click(button("Explore the saved example"));
  await goTo(user, "Checklist");
  expect(paper()).toContain(`${EXAMPLE_LABEL}.`);
  expect(paper()).toContain("also not listed: 6");
  await user.click(screen.getAllByRole("checkbox")[0]!);
  expect(within(document.querySelector(".paper")!).getAllByLabelText("Done", { selector: ".box" })).toHaveLength(1);
});

// --- Warnings in every document ---------------------------------------------

const FILE: Origin = { source: "file", isExample: false, isFalseExample: false };
const LEFT_OUT = "Items removed: 1.";
const partly: AnalysisResponse = {
  ...EXAMPLE,
  state: "partial",
  issues: [{ stage: "review", code: "claim_rejected", message: LEFT_OUT }],
};

test.each([
  ["a live result", LIVE, null],
  ["the saved example", SAVED_EXAMPLE, EXAMPLE_LABEL],
  ["an opened project", FILE, FILE_LABEL],
])("no warning depends on the optional lists: %s", (_, origin, label) => {
  // A partial result, with one decision of each kind, made on replies, one of which was changed.
  let p = newProject(partly, origin);
  const record = (topicId: string, ids: string[], outcome: Draft["outcome"], text: string, reply: string) => {
    const draft: Draft = {
      decisionId: null, requirementIds: ids, outcome, text, replyIds: [reply],
      condition: outcome === "conditional" ? "if it fits" : "",
    };
    p = decide(decide(p, { type: "draft", topicId, draft }), { type: "record", topicId });
  };
  p = decide(p, { type: "add-reply", topicId: "Q-001", sample: "Offline matters most." });
  record("Q-001", ["REQ-002"], "required", "Works offline", "REPLY-001");
  record("Q-001", ["REQ-003"], "excluded", "Live-only data", "REPLY-001");
  p = decide(p, { type: "add-reply", topicId: "Q-002" });
  p = decide(p, { type: "edit-reply", id: "REPLY-002", text: "One screen if it fits." });
  record("Q-002", ["REQ-004", "REQ-005"], "conditional", "One screen", "REPLY-002");
  p = decide(p, { type: "edit-reply", id: "REPLY-002", text: "Several screens." });
  record("Q-003", ["REQ-007"], "optional", "Android too", "REPLY-001");

  const { work } = p;
  const state = work.record;
  const title = titleOf(partly, "My title");
  const briefLines = shownLines(work.brief, decidedBriefLines(partly, state.decisions), state.decisions);
  const checkLines = shownLines(work.checklist, decidedChecklistLines(partly, state.decisions), state.decisions);
  const printed = (kind: "brief" | "checklist", withSources: boolean) => {
    render(
      <PrintDocument
        kind={kind} title={title} result={partly} origin={origin} state={state} removed={0}
        lines={kind === "brief" ? briefLines : checkLines} withSources={withSources}
        questions={kind === "brief" ? listedQuestions(partly, state) : []}
      />,
    );
    const text = paper();
    cleanup();
    return text;
  };
  const documents = {
    "brief, short": printed("brief", false),
    "brief, all": printed("brief", true),
    "checklist, short": printed("checklist", false),
    "checklist, all": printed("checklist", true),
    "brief.md": briefMarkdown(work.brief, listedQuestions(partly, state), partly, state, origin, title),
    "checklist.md": checklistMarkdown(work.checklist, partly, state, origin, title),
    "record.md": recordMarkdown(partly, state, origin),
    "open-questions.md": openQuestionsMarkdown(partly, state, origin),
  };
  for (const [name, text] of Object.entries(documents)) {
    const expected = [
      ...(label ? [label] : []),
      "Partial analysis.",
      LEFT_OUT,
      "may have misread or missed requirements",
      "does not prove that the client agreed",
      "Based on made-up sample replies, not on anything a client wrote: DEC-001, DEC-002, DEC-004.",
      "Check before sending: changed after a decision was recorded on it: REPLY-002.",
    ];
    for (const warning of expected) expect(text, `${name}: ${warning}`).toContain(warning);
    if (!label) expect(text, name).not.toMatch(/Saved example|Opened from a project/);
  }
  // Each decided line says so itself, because the list of decisions may be left out.
  const lines = (text: string) => text.match(/recorded decision, not verified\]/g)?.length;
  expect(lines(documents["brief, short"])).toBe(4);
  expect(lines(documents["checklist, short"])).toBe(3); // Exclusions are not in the checklist.
  expect(documents["brief, short"]).not.toContain("Decisions recorded after the request");
});
