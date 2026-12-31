// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import { EXAMPLES } from "./lib/examples";
import { projectTitle } from "./lib/requirements";
import {
  analyzeButton,
  complete,
  consentBox,
  failWith,
  mockApi,
  open,
  openResult,
  partial,
  reply,
  requestBox,
  setUpDom,
  submit,
} from "./test/app";

setUpDom();

const card = (id: string) => document.getElementById(`requirement-${id}`)!;
const mark = (id: string) => within(card(id)).getByRole<HTMLInputElement>("checkbox");
const shown = () => [...document.querySelectorAll(".requirement")].map((e) => e.id.slice(-7));
const highlighted = () =>
  [...document.querySelectorAll("mark")].map((element) => element.textContent).join("");
const source = () => within(screen.getByRole("region", { name: "Original request" }));

/** True if the browser would ask before closing the page. */
const asksBeforeLeaving = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

function mockDownload() {
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
}

// --- Project title and summary ----------------------------------------------

test("the project title is existing text, with its source", async () => {
  await openResult(complete);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    complete.requirements[0].claim,
  );
  expect(screen.getByText("First confirmed requirement, REQ-001")).toBeTruthy();
});

test("the title prefers a confirmed goal, and quotes the request if nothing is confirmed", () => {
  const goal = structuredClone(complete);
  goal.requirements[1]!.category = "objective";
  expect(projectTitle(goal).text).toBe(goal.requirements[1]!.claim);

  expect(projectTitle(partial)).toEqual({
    text: "Hi 👋 We need an app for our two-day community festival.",
    source: "Opening words of the request",
    isQuote: true,
  });
  const long = projectTitle({ ...partial, original_text: `\n \n${"👋 word ".repeat(40)}` });
  expect([...long.text].length).toBeLessThanOrEqual(91);
  expect(long.text).toMatch(/^👋 word .*…$/u);
});

test("a summary card opens the matching items from any tab", async () => {
  const user = await openResult(complete, "Brief");
  await user.click(screen.getByRole("button", { name: "Missing 3" }));
  expect(screen.getByRole("tab", { name: "Requirements" }).ariaSelected).toBe("true");
  expect(shown()).toEqual(["REQ-009", "REQ-010", "REQ-011"]);
  expect(screen.getByRole("button", { name: "Missing 3" }).ariaPressed).toBe("true");
});

test("grouping by topic keeps every record once", async () => {
  const user = await openResult(complete);
  await user.selectOptions(screen.getByLabelText("Group by"), "Topic");
  expect(within(screen.getByRole("region", { name: "Legal" })).getByRole("heading", { level: 4 }))
    .toBeTruthy();
  expect(shown().sort()).toEqual(complete.requirements.map((r) => r.id).sort());
});

// --- Evidence inspector -----------------------------------------------------

test("previous and next go through the quotes in list order and wrap around", async () => {
  const user = await openResult(complete);
  const order = ["001", "005", "007", "006", "008", "002", "003", "004"].map((n) => `REQ-${n}`);
  const next = source().getByRole("button", { name: "Next quote" });
  for (const [index, id] of [...order, order[0]!].entries()) {
    await user.click(next);
    expect(card(id).className).toContain("active");
    expect(source().getByText(`${(index % 8) + 1} of 8`)).toBeTruthy();
  }
  await user.click(source().getByRole("button", { name: "Previous quote" }));
  expect(card("REQ-004").className).toContain("active");
  expect(document.querySelectorAll(".requirement.active")).toHaveLength(1);
});

test("the first step back starts from the last quote", async () => {
  const user = await openResult(complete);
  await user.click(source().getByRole("button", { name: "Previous quote" }));
  expect(card("REQ-004").className).toContain("active");
});

test("stepping follows the status filter", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Unclear 2" }));
  await user.click(source().getByRole("button", { name: "Next quote" }));
  expect(source().getByText("1 of 2")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Missing 3" }));
  expect(source().queryByRole("button", { name: "Next quote" })).toBeNull();
});

test("choosing quoted text finds its item, even behind a filter, by mouse or keyboard", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Missing 3" }));
  await user.click(source().getByRole("button", { name: "Do not collect any personal data" }));
  expect(card("REQ-007").className).toContain("active");
  expect(highlighted()).toBe("Do not collect any personal data");

  const other = source().getByRole("button", { name: "Include a map of the food stalls" });
  other.focus();
  await user.keyboard("{Enter}");
  expect(card("REQ-005").className).toContain("active");
  expect(document.activeElement).toBe(other); // Focus stays where the reader is.
});

test("text quoted by two items goes through both", async () => {
  const shared = structuredClone(complete);
  const [first, second] = shared.requirements;
  if (first!.status === "missing" || second!.status === "missing") throw new Error("fixture");
  second!.evidence = structuredClone(first!.evidence);
  const user = await openResult(shared);
  const text = source().getByRole("button", { name: first!.evidence[0].quote });
  await user.click(text);
  expect(card("REQ-001").className).toContain("active");
  await user.click(text);
  expect(card("REQ-002").className).toContain("active");
});

test("the source sheet opens with a quote, and Escape or Back closes it", async () => {
  const user = await openResult(complete);
  const toggle = () => source().getByRole("button", { name: /the original request/ });
  expect(toggle().ariaExpanded).toBe("false");
  await user.click(within(card("REQ-005")).getByRole("button"));
  expect(toggle().ariaExpanded).toBe("true");
  source().getByRole("button", { name: "Next quote" }).focus();
  await user.keyboard("{Escape}");
  expect(toggle().ariaExpanded).toBe("false");
  expect(document.activeElement).toBe(toggle());

  await user.click(toggle());
  await user.click(source().getByRole("button", { name: "Back to REQ-005" }));
  expect(toggle().ariaExpanded).toBe("false");
  expect(document.activeElement).toBe(card("REQ-005"));
});

// --- Review marks -----------------------------------------------------------

test("a review mark is the user's own and changes neither the record nor the network", async () => {
  const sent = mockApi(reply(complete));
  const user = open();
  await submit(user, complete.original_text);
  await screen.findByRole("tablist");
  const before = card("REQ-003").querySelector(".requirement-meta")!.textContent;

  await user.click(mark("REQ-003"));
  await user.click(mark("REQ-009")); // Missing items can be reviewed too.
  expect(screen.getByText("2 of 11")).toBeTruthy();
  expect(card("REQ-003").querySelector(".requirement-meta")!.textContent).toBe(before);
  expect(before).toContain("Unclear");
  expect(screen.getByRole("button", { name: "Unclear 2" })).toBeTruthy();
  expect(screen.getByText(/do not verify an item or change its AI status/)).toBeTruthy();
  expect(sent).toHaveLength(1);
  expect(localStorage.length + sessionStorage.length).toBe(0);

  await user.click(screen.getByRole("tab", { name: "Brief" }));
  await user.click(screen.getByRole("tab", { name: "Requirements" }));
  expect(mark("REQ-003").checked).toBe(true);
  await user.click(mark("REQ-003"));
  expect(screen.getByText("1 of 11")).toBeTruthy();
});

test("the inspector marks the same item", async () => {
  const user = await openResult(complete);
  await user.click(within(card("REQ-005")).getByRole("button"));
  await user.click(source().getByRole("checkbox", { name: "Reviewed by you: REQ-005" }));
  expect(mark("REQ-005").checked).toBe(true);
});

test("marking an item in the unreviewed list moves on to the next one", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Unclear 2" }));
  await user.selectOptions(screen.getByLabelText("Show"), "Not reviewed yet");
  await user.click(mark("REQ-003"));
  expect(shown()).toEqual(["REQ-004"]);
  expect(document.activeElement).toBe(card("REQ-004"));
  await user.click(mark("REQ-004"));
  expect(shown()).toEqual([]);
  expect(document.activeElement).toBe(screen.getByLabelText("Show"));
  await user.click(screen.getByRole("button", { name: "Show all items" }));
  expect(shown()).toHaveLength(11);
});

test("review marks do not carry over to a new analysis", async () => {
  const user = await openResult(complete);
  await user.click(mark("REQ-001"));
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  await submit(user, complete.original_text);
  await waitFor(() => expect(screen.getByText("0 of 11")).toBeTruthy());
});

// --- Unsaved work -----------------------------------------------------------

test("leaving asks first only while there is something to lose", async () => {
  mockDownload();
  const user = await openResult(complete, "Brief");
  expect(asksBeforeLeaving()).toBe(false);
  const line = screen.getByDisplayValue("The app includes a map of the food stalls.");
  await user.type(line, "!");
  expect(asksBeforeLeaving()).toBe(true);
  expect(screen.getByText(/changes that are not downloaded/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Download .md" }));
  expect(asksBeforeLeaving()).toBe(false);
  await user.type(line, "?");
  expect(asksBeforeLeaving()).toBe(true);
  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(asksBeforeLeaving()).toBe(false);

  await user.click(screen.getByRole("tab", { name: "Checklist" }));
  await user.click(screen.getAllByRole("checkbox")[0]!);
  await user.click(screen.getByRole("tab", { name: "Questions" }));
  expect(asksBeforeLeaving()).toBe(true);
  await user.click(screen.getByRole("button", { name: "Start over" }));
  expect(asksBeforeLeaving()).toBe(false);
});

test("a blank added line is not work to lose, and leaving stays free without changes", async () => {
  const user = await openResult(complete, "Brief");
  await user.click(screen.getByRole("button", { name: "Add a line to Objective" }));
  expect(asksBeforeLeaving()).toBe(false);
  expect(screen.getByText(/Unchanged since it was generated/)).toBeTruthy();
  await user.keyboard("Sell more tickets");
  expect(asksBeforeLeaving()).toBe(true);

  await user.click(screen.getByRole("button", { name: "Reset" }));
  vi.mocked(window.confirm).mockClear();
  for (const tab of ["Requirements", "Questions", "Checklist", "Brief"]) {
    await user.click(screen.getByRole("tab", { name: tab }));
  }
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  await user.click(screen.getByRole("button", { name: "Close editor" }));
  expect(window.confirm).not.toHaveBeenCalled();
  expect(asksBeforeLeaving()).toBe(false);
});

test("a new analysis asks before it replaces unsaved work, and sends nothing if declined", async () => {
  const user = await openResult(complete);
  await user.click(mark("REQ-001"));
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  const sent = mockApi(failWith("INTERNAL_ERROR", 500));
  vi.mocked(window.confirm).mockReturnValue(false);
  await user.click(consentBox());
  await user.click(analyzeButton());
  expect(vi.mocked(window.confirm).mock.lastCall![0]).toMatch(/replace your review marks/);
  expect(sent).toEqual([]);
  expect(consentBox().checked).toBe(true); // Nothing was sent, so consent was not used up.
  expect(mark("REQ-001").checked).toBe(true);
});

test("the editor can be closed without a new analysis", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  await waitFor(() => expect(document.activeElement).toBe(requestBox()));
  await user.click(screen.getByRole("button", { name: "Close editor" }));
  expect(screen.queryByLabelText("Client request")).toBeNull();
  expect(shown()).toHaveLength(11);
});

test("the chosen example is marked until the text changes", async () => {
  mockApi(reply(complete));
  const user = open();
  const example = () => screen.getByRole("button", { name: new RegExp(EXAMPLES[1].title) });
  await user.click(example());
  expect(example().ariaPressed).toBe("true");
  await user.type(requestBox(), "!");
  expect(example().ariaPressed).toBe("false");
});

// --- Brief and checklist ----------------------------------------------------

test("a traceability ID leads to its requirement", async () => {
  const user = await openResult(complete, "Brief");
  await user.click(screen.getByRole("button", { name: /^REQ-006: show/ }));
  expect(document.activeElement).toBe(card("REQ-006"));
});

test("the printed page keeps edited text, its label, the questions and the warning", async () => {
  const user = await openResult(complete, "Brief");
  await user.type(screen.getByDisplayValue("A countdown to the opening is shown."), " Big.");
  const line = screen.getByDisplayValue("A countdown to the opening is shown. Big.").closest("li")!;
  expect(line.querySelector(".print-only")!.textContent).toBe(
    "A countdown to the opening is shown. Big.",
  );
  expect(line.textContent).toContain("Edited by you, not verified");
  const footer = document.querySelector(".document > footer")!.textContent!;
  for (const question of complete.questions) expect(footer).toContain(question.question);
  expect(footer).toContain("may have misread or missed requirements");
  window.print = vi.fn();
  await user.click(screen.getByRole("button", { name: "Print" }));
  expect(window.print).toHaveBeenCalledOnce();
});

test("optional and conditional work never counts towards required progress", async () => {
  const user = await openResult(complete, "Checklist");
  const progress = screen.getByRole<HTMLProgressElement>("progressbar", {
    name: "Required items done",
  });
  const rail = within(screen.getByRole("complementary", { name: "About this checklist" }));
  expect([progress.value, progress.max]).toEqual([0, 2]);

  await user.click(screen.getByRole("checkbox", { name: /countdown/ }));
  await user.click(screen.getByRole("checkbox", { name: /lost-and-found/ }));
  expect(progress.value).toBe(0);
  expect(rail.getByText("0 of 2 done")).toBeTruthy();
  expect(rail.getAllByText("1 of 1 done")).toHaveLength(2);

  await user.click(screen.getByRole("checkbox", { name: /map of the food/ }));
  expect(progress.value).toBe(1);

  await user.click(screen.getByRole("button", { name: "Add a line to Added by you" }));
  expect(rail.queryByText("0 of 1 done")).toBeNull(); // Empty lines are not items yet.
  await user.keyboard("Hand over");
  expect(rail.getByText("0 of 1 done")).toBeTruthy();
  expect(progress.max).toBe(2);
});

test("a checklist without required items shows no progress bar", async () => {
  const optional = structuredClone(complete) as AnalysisResponse;
  optional.checklist!.items = optional.checklist!.items.filter((i) => i.modality === "optional");
  await openResult(optional, "Checklist");
  expect(screen.getByText("There are no required items.")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("Home and End move to the first and last tab", async () => {
  await openResult(complete);
  const list = screen.getByRole("tablist");
  fireEvent.keyDown(list, { key: "End" });
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Checklist" }));
  fireEvent.keyDown(list, { key: "Home" });
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Requirements" }));
});
