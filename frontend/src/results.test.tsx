// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import {
  complete,
  failWith,
  mockApi,
  openResult,
  partial,
  reply,
  requestBox,
  setUpDom,
  submit,
  goTo,
} from "./test/app";

setUpDom();

const card = (id: string) => document.getElementById(`requirement-${id}`)!;
const highlighted = () =>
  [...document.querySelectorAll("mark")].map((mark) => mark.textContent).join("");
const sourceText = () => screen.getByLabelText("Original request text").textContent;

async function readDownload(user: Awaited<ReturnType<typeof openResult>>) {
  let blob: Blob | undefined;
  let filename = "";
  URL.createObjectURL = (b) => {
    blob = b as Blob;
    return "blob:test";
  };
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    filename = this.download;
  });
  await user.click(screen.getByRole("button", { name: "Download .md" }));
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob!);
  });
  return { filename, text };
}

// --- Requirements and evidence ---------------------------------------------

test("shows actual counts and every record, and filters by status", async () => {
  const user = await openResult(complete);
  const filters = within(screen.getByRole("group", { name: "Filter by status" }));
  const names = filters.getAllByRole("button").map((b) => b.textContent);
  expect(names).toEqual(["All 11", "Confirmed 6", "Unclear 2", "Missing 3"]);
  for (const record of complete.requirements) {
    expect(card(record.id).textContent).toContain(record.claim);
    expect(card(record.id).textContent).toContain(record.reason);
  }
  await user.click(filters.getByRole("button", { name: /Missing/ }));
  expect(document.querySelectorAll(".requirement")).toHaveLength(3);
});

test("keeps kinds of requirement apart", async () => {
  await openResult(complete);
  const inGroup = (title: string) =>
    within(screen.getByRole("region", { name: title }))
      .getAllByRole("heading", { level: 4 })
      .map((h) => h.closest("li")!.id.slice(-7));
  expect(inGroup("Required")).toEqual(["REQ-001", "REQ-005"]);
  expect(inGroup("Excluded")).toEqual(["REQ-007"]);
  expect(inGroup("Conditional")).toEqual(["REQ-006"]);
  expect(inGroup("Optional")).toEqual(["REQ-008"]);
  expect(inGroup("Goals, background and limits")).toEqual(["REQ-002"]);
  expect(inGroup("Unclear")).toEqual(["REQ-003", "REQ-004"]);
  expect(card("REQ-007").textContent).toContain("Confirmed exclusion");
  expect(card("REQ-006").textContent).toContain("Condition: If the total stays under $5,000");
  expect(document.body.textContent).not.toMatch(/\d\s?%|confidence/i);
});

test("highlights every quote exactly, after emoji and line breaks", async () => {
  const user = await openResult(complete);
  expect(complete.original_text).toMatch(/👋[\s\S]*\n/u);
  for (const record of complete.requirements) {
    if (record.status === "missing") {
      expect(within(card(record.id)).queryByRole("button", { name: /Show in request/ })).toBeNull();
      expect(card(record.id).querySelector("q")).toBeNull();
      continue;
    }
    await user.click(within(card(record.id)).getByRole("button", { name: /Show in request/ }));
    expect(highlighted()).toBe(record.evidence[0].quote);
    expect(screen.getByText(/Highlighted: evidence for/).textContent).toContain(record.id);
    expect(sourceText()).toBe(complete.original_text);
  }
  expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Back to REQ-008" }));
  expect(document.activeElement).toBe(card("REQ-008"));
});

test("shows overlapping quotes, and never treats the request as HTML", async () => {
  const text = 'Hi 👩‍💻 <img src=x onerror="alert(1)">\nWe need a shop';
  const at = (quote: string) => {
    const start = [...text.slice(0, text.indexOf(quote))].length;
    return { quote, start, end: start + [...quote].length };
  };
  const quotes = ['<img src=x onerror="alert(1)">\nWe need', "We need a shop"];
  const result = structuredClone(complete);
  const record = result.requirements[0];
  if (record.status !== "confirmed") throw new Error("unexpected fixture");
  record.evidence = [at(quotes[0]!), at(quotes[1]!)];
  const only: AnalysisResponse = {
    ...result,
    original_text: text,
    requirements: [record],
    questions: [],
  };
  const user = await openResult(only);
  for (const quote of quotes) {
    const button = within(card(record.id))
      .getAllByRole("button")
      .find((b) => b.querySelector("q")!.textContent === quote)!;
    await user.click(button);
    expect(highlighted()).toBe(quote);
  }
  expect(document.querySelector("img")).toBeNull();
  expect(sourceText()).toBe(text);
});

test("results keep their own source when the editor changes", async () => {
  const user = await openResult(complete);
  expect(screen.queryByText(/as it was when you analyzed it/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  await user.type(requestBox(), " And a blog.");
  expect(screen.getByText(/as it was when you analyzed it/)).toBeTruthy();
  expect(sourceText()).toBe(complete.original_text);
});

test("a failed second analysis keeps the earlier results and edits", async () => {
  const user = await openResult(complete, "Brief");
  await user.type(screen.getByDisplayValue("The app includes a map of the food stalls."), "!");
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  mockApi(failWith("PROVIDER_UNAVAILABLE", 502));
  await submit(user, "Another request");
  expect(await screen.findByText("The results below are from your earlier analysis.")).toBeTruthy();
  expect(screen.getByDisplayValue("The app includes a map of the food stalls.!")).toBeTruthy();
});

test("a new analysis starts from fresh copies", async () => {
  const user = await openResult(complete, "Brief");
  await user.type(screen.getByDisplayValue("The app includes a map of the food stalls."), "!");
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  mockApi(reply(complete));
  await submit(user, complete.original_text);
  await waitFor(() => expect(screen.queryByText("Analyzing the request…")).toBeNull());
  await goTo(user, "Brief");
  expect(screen.getByDisplayValue("The app includes a map of the food stalls.")).toBeTruthy();
});

test("start over clears everything", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Start over" }));
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(requestBox().value).toBe("");
});

// --- Honesty ----------------------------------------------------------------

test("a complete result still warns about mistakes and omissions", async () => {
  await openResult(complete);
  expect(screen.getByText(/AI-reviewed but can still be wrong, and requirements can be missing/)).toBeTruthy();
});

test("a failed review is shown as partial, with nothing confirmed", async () => {
  const user = await openResult(partial);
  expect(screen.getByRole("heading", { name: "Partial results" })).toBeTruthy();
  expect(screen.getByText(/Treat everything here as unconfirmed/)).toBeTruthy();
  expect(screen.getByText(partial.issues[0]!.message)).toBeTruthy();
  expect(screen.getByText(/were not reviewed/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Confirmed 0" })).toBeTruthy();
  for (const tab of ["Brief", "Checklist"]) {
    await goTo(user, tab);
    expect(screen.getByText(new RegExp(`There is no ${tab.toLowerCase()}`))).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Download/ })).toBeNull();
  }
});

test("dropped items are reported without claiming that the review failed", async () => {
  const message = "Items removed: 1.";
  await openResult({
    ...complete,
    state: "partial",
    issues: [{ stage: "review", code: "claim_rejected", message }],
  });
  expect(screen.getByText("Some of the analysis was left out.")).toBeTruthy();
  expect(screen.getByText(message)).toBeTruthy();
});

// --- Questions --------------------------------------------------------------

test("questions keep their order, copy, and lead to their requirements", async () => {
  const user = await openResult(complete, "Questions");
  const panel = within(screen.getByRole("tabpanel"));
  const headings = panel.getAllByRole("heading").map((h) => h.textContent);
  expect(headings).toEqual([
    "P1: Ask first",
    ...complete.questions.filter((q) => q.priority === "P1").map((q) => q.question),
    "P2: Ask before building",
    ...complete.questions.filter((q) => q.priority === "P2").map((q) => q.question),
  ]);

  const first = complete.questions[0]!;
  await user.click(panel.getByRole("button", { name: `Copy question: ${first.question}` }));
  expect(await navigator.clipboard.readText()).toBe(first.question);
  await user.click(panel.getByRole("button", { name: "Copy all questions" }));
  const copied = await navigator.clipboard.readText();
  expect(copied.split("\n")).toEqual(complete.questions.map((q, i) => `${i + 1}. ${q.question}`));

  const id = first.requirement_ids[0];
  await user.click(panel.getAllByRole("button", { name: new RegExp(`^${id}`) })[0]!);
  expect(screen.getByRole("tab", { name: /^Understand/ }).ariaSelected).toBe("true");
  expect(document.activeElement).toBe(card(id));
});

test("opening a requirement clears a filter that would hide it", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: /^Confirmed/ }));
  await goTo(user, "Questions");
  await user.click(screen.getByRole("button", { name: /^REQ-011/ }));
  expect(document.activeElement).toBe(card("REQ-011"));
});

test("a blocked clipboard is reported", async () => {
  const user = await openResult(complete, "Questions");
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("blocked"));
  await user.click(screen.getByRole("button", { name: "Copy all questions" }));
  expect(await screen.findAllByText("Copy failed")).toHaveLength(2); // Visible and announced.
});

test("tabs work with the arrow keys", async () => {
  const user = await openResult(complete);
  screen.getByRole("tab", { name: /^Understand/ }).focus();
  await user.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: /^Deliver/ }));
  expect(screen.getByRole("tabpanel").textContent).toContain("Project brief");
});

// --- Brief ------------------------------------------------------------------

test.each(["Brief", "Checklist"])("removing lines of the %s never loses the keyboard focus", async (part) => {
  const user = await openResult(complete, part);
  const buttons = () => screen.queryAllByRole("button", { name: /^Remove: / });
  const focused = () => document.activeElement;
  const section = (button: Element) => button.closest(".group");

  // The next line, and the one before it at the end of a section.
  const list = buttons();
  const first = list.findIndex((b, i) => list[i + 1] && section(b) === section(list[i + 1]!));
  const last = list.findLastIndex((b, i) => section(b) === section(list[first]!) && i > first);
  list[first]!.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(list[first + 1]));
  if (last > first + 1) {
    list[last]!.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe(list[last - 1]));
  }

  // The last line of a section, whether or not the section stays.
  while (buttons().length) {
    const left = buttons().length;
    buttons()[0]!.focus();
    await user.keyboard("{Enter}");
    expect(buttons()).toHaveLength(left - 1);
    await waitFor(() => expect(focused()!.matches(".remove, .add, .document-title")).toBe(true));
  }
});

test("holding Enter removes one line, not the lines after it", async () => {
  const user = await openResult(complete, "Brief");
  const count = () => screen.getAllByRole("button", { name: /^Remove: / }).length;
  const before = count();
  screen.getAllByRole("button", { name: /^Remove: / })[0]!.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  await user.keyboard("{Enter>3/}"); // One press that repeats.
  expect(count()).toBe(before - 2);

  const button = screen.getAllByRole("button", { name: /^Remove: / })[0]!;
  expect(fireEvent.keyDown(button, { key: "Enter", repeat: true })).toBe(false);
  expect(fireEvent.keyDown(button, { key: "Tab", repeat: true })).toBe(true); // Not blocked.
});

test("the brief can be edited, exported and reset without touching the analysis", async () => {
  const user = await openResult(complete, "Brief");
  const map = "The app includes a map of the food stalls.";
  const line = screen.getByDisplayValue(map);
  await user.clear(line);
  await user.type(line, "A <b>printed</b> map");
  expect(screen.getByText("Edited by you, not verified")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Add a line to Exclusions (not part of the project)" }));
  await user.keyboard("No ads");
  await user.click(screen.getByRole("button", { name: /^Remove: A countdown/ }));
  expect(screen.getByText(/Generated lines removed: 1/)).toBeTruthy();

  const { filename, text } = await readDownload(user);
  expect(filename).toBe("briefready-brief.md");
  expect(text).toContain("- A \\<b>printed\\</b> map (REQ-005) *edited*");
  expect(text).toContain(
    "## Exclusions (not part of the project)\n\n- The app does not collect any personal data. (REQ-007)\n- No ads *added*",
  );
  expect(text).toContain("## Optional\n\nNone identified.");
  expect(text).toContain("were written by the user and not verified");
  await user.click(screen.getByRole("button", { name: "Copy brief" }));
  expect(await navigator.clipboard.readText()).toBe(text);

  await goTo(user, "Requirements");
  expect(card("REQ-005").textContent).toContain(map);
  await goTo(user, "Brief");
  expect(screen.getByDisplayValue("No ads")).toBeTruthy(); // Edits survive switching tabs.

  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getByDisplayValue(map)).toBeTruthy();
  expect(screen.queryByDisplayValue("No ads")).toBeNull();
  expect(screen.queryByText(/by you, not verified/)).toBeNull();
});

test("the unedited export holds every record, condition and question", async () => {
  const user = await openResult(complete, "Brief");
  const { text } = await readDownload(user);
  for (const record of complete.requirements) expect(text).toContain(`(${record.id})`);
  for (const question of complete.questions) expect(text).toContain(question.question);
  expect(text).toContain("if the total stays under $5,000");
  expect(text).toContain("- Unclear: The app works without internet. (REQ-003)");
  expect(text).toContain("- Not decided: Which phones the app must support (REQ-009)");
  expect(text).toContain("may have misread or missed requirements");
  expect(text).not.toMatch(/\*(edited|added)\*/);
});

test("one edited line can be restored", async () => {
  const user = await openResult(complete, "Brief");
  const map = "The app includes a map of the food stalls.";
  await user.type(screen.getByDisplayValue(map), " Edited");
  await user.click(screen.getByRole("button", { name: `Restore “${map}”` }));
  expect(screen.getByDisplayValue(map)).toBeTruthy();
});

// --- Checklist --------------------------------------------------------------

test("the checklist keeps modality through ticking, editing, export and reset", async () => {
  const user = await openResult(complete, "Checklist");
  const items = complete.checklist!.items;
  expect(screen.getAllByRole("checkbox")).toHaveLength(items.length);
  expect(screen.queryByDisplayValue(/personal data/)).toBeNull(); // Excluded.
  expect(screen.queryByDisplayValue(/without internet/)).toBeNull(); // Unresolved.

  const optional = within(
    screen.getByRole("region", { name: "Optional: not a commitment" }),
  );
  await user.click(optional.getByRole("checkbox"));
  await user.type(optional.getByRole("textbox"), " On the home screen.");
  await user.click(screen.getByRole("button", { name: "Add a line to Added by you" }));
  await user.keyboard("Hand over the code");

  const { filename, text } = await readDownload(user);
  expect(filename).toBe("briefready-checklist.md");
  expect(text).toContain(
    "## Optional: not a commitment\n\n- [x] A countdown to the opening is shown. On the home screen. (REQ-008) *edited*",
  );
  expect(text).toMatch(/## Conditional: only if the condition is met\n\n- \[ \] A lost-and-found/);
  expect(text).toContain("## Added by you\n\n- [ ] Hand over the code *added*");

  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getAllByRole<HTMLInputElement>("checkbox").some((c) => c.checked)).toBe(false);
  expect(screen.getAllByRole("checkbox")).toHaveLength(items.length);
});

test("nothing is written to browser storage", async () => {
  const user = await openResult(complete, "Checklist");
  await user.click(screen.getAllByRole("checkbox")[0]!);
  expect(localStorage.length + sessionStorage.length).toBe(0);
  expect(document.cookie).toBe("");
});
