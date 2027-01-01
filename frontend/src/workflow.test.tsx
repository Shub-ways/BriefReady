// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import { complete, mockApi, open, openResult, partial, reply, setUpDom, submit, type User, goTo } from "./test/app";

setUpDom();

const topic = (id: string) => within(document.getElementById(`topic-${id}`)!);
const go = (user: User, name: string) => goTo(user, name);
const message = () => screen.getByRole("group", { name: "Message to the client" }).textContent!;
const region = (name: string) => within(screen.getByRole("region", { name }));
const texts = (name: string) =>
  region(name).getAllByRole<HTMLTextAreaElement>("textbox").map((box) => box.value);
const asksBeforeLeaving = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

async function addReply(user: User, id: string, text: string) {
  await user.click(topic(id).getByRole("button", { name: `Add a client reply to ${id}` }));
  await user.paste(text); // The new box has the focus.
}

async function record(user: User, id: string, outcome: string, text = "", condition = "") {
  await user.click(topic(id).getByRole("button", { name: `Record a decision for ${id}` }));
  await fill(user, id, outcome, text, condition);
}

async function fill(user: User, id: string, outcome: string, text = "", condition = "") {
  await user.click(topic(id).getByRole("radio", { name: new RegExp(`^${outcome}`) }));
  if (condition) {
    await user.click(topic(id).getByLabelText("Condition"));
    await user.paste(condition);
  }
  if (text) {
    const box = topic(id).getByLabelText(/^(Your reading|What is still open)/);
    await user.clear(box);
    await user.click(box);
    await user.paste(text);
  }
  await user.click(topic(id).getByRole("button", { name: /^(Record decision|Save changes)$/ }));
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test("a decision updates the documents but never the analysis, the counts or the network", async () => {
  const frozen = deepFreeze(structuredClone(complete)); // Any write would throw.
  const sent = mockApi(reply(frozen));
  // The app parses its own copy of the response, so the screen is compared as well.
  const user = open();
  await submit(user, frozen.original_text);
  await screen.findByRole("tablist");
  const cards = () => [...document.querySelectorAll(".requirement")].map((c) => c.querySelector(".status")!.textContent + c.querySelector("h4")!.textContent + [...c.querySelectorAll("q")].map((q) => q.textContent));
  const before = cards();

  await go(user, "Questions");
  await addReply(user, "Q-001", "Offline matters most.\nUpdates can wait.");
  await record(user, "Q-001", "Required", "Works offline and updates when it has a signal");
  const decision = within(screen.getByRole("region", { name: "Decision DEC-001" }));
  expect(decision.getByText("Recorded by you from the client’s reply (REPLY-001), not verified")).toBeTruthy();
  expect(decision.getByText(/about REQ-003, REQ-004/)).toBeTruthy();
  // The client's words and the user's reading stay apart.
  expect(topic("Q-001").getByLabelText<HTMLTextAreaElement>("Client’s reply REPLY-001").value).toBe("Offline matters most.\nUpdates can wait.");

  await go(user, "Brief");
  expect(texts("Required by decisions you recorded")).toEqual(["Works offline and updates when it has a signal"]);
  expect(texts("Confirmed requirements")).toEqual(["An app is built for a two-day community festival.", "The app includes a map of the food stalls."]);
  expect(texts("Open decisions").join()).not.toMatch(/internet|schedule changes/);
  expect(region("Decisions recorded after the request").getByText(/Offline matters most/)).toBeTruthy();
  await go(user, "Checklist");
  expect(texts("Required")).toContain("Works offline and updates when it has a signal");
  expect(screen.getByRole<HTMLProgressElement>("progressbar").max).toBe(3);
  expect(screen.getByText("From decisions you recorded, not verified: 1")).toBeTruthy();

  await go(user, "Requirements");
  expect(cards()).toEqual(before);
  for (const name of ["Confirmed 6", "Unclear 2", "Missing 3"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  expect(document.getElementById("requirement-REQ-003")!.textContent).toContain("Your record DEC-001: required, not verified");
  expect(sent).toHaveLength(1);
  expect(localStorage.length + sessionStorage.length).toBe(0);
  expect(document.cookie).toBe("");
});

test("a shared question is grouped without being called a contradiction or given a score", async () => {
  await openResult(complete, "Questions");
  expect(topic("Q-001").getByText(/They may conflict or simply belong together: BriefReady has not checked/)).toBeTruthy();
  expect(topic("Q-001").getByText("It must work without internet")).toBeTruthy();
  expect(topic("Q-001").getAllByText(/AI finding: unclear. Your record: none yet/)).toHaveLength(2);
  expect(topic("Q-002").queryByText(/One question covers/)).toBeNull();
  expect(screen.getByRole("tabpanel").textContent).not.toMatch(/contradict|score|\d\s?%|readiness/i);
});

test("a condition must be written, and the form says what is missing", async () => {
  const user = await openResult(complete, "Questions");
  await user.click(topic("Q-002").getByRole("button", { name: "Record a decision for Q-002" }));
  await user.click(topic("Q-002").getByRole("button", { name: "Record decision" }));
  expect(topic("Q-002").getByText("Choose an outcome.")).toBeTruthy();
  await fill(user, "Q-002", "Conditional", "Supports Android");
  expect(topic("Q-002").getByText(/Write the condition/)).toBeTruthy();
  expect(document.activeElement).toBe(topic("Q-002").getByLabelText("Condition"));
  await user.keyboard("if it fits the budget");
  await user.click(topic("Q-002").getByRole("button", { name: "Record decision" }));
  await go(user, "Brief");
  expect(texts("Conditional")).toContain("Supports Android (Condition: if it fits the budget)");
  await go(user, "Checklist");
  expect(texts("Conditional: only if the condition is met")).toContain("Supports Android (Condition: if it fits the budget)");
  expect(screen.getByRole<HTMLProgressElement>("progressbar").max).toBe(2);
});

test("an incomplete answer can be kept, with several replies, and the item stays open", async () => {
  const user = await openResult(complete, "Questions");
  await addReply(user, "Q-002", "Probably iPhone?");
  expect(topic("Q-002").getByText("Answer noted, still open")).toBeTruthy();
  await addReply(user, "Q-002", "Let me ask my partner.");
  await record(user, "Q-002", "Still open");
  expect(screen.getByText("Recorded by you from the client’s replies (REPLY-001, REPLY-002), not verified")).toBeTruthy();
  expect(message()).toContain("Should the app run on iPhone");
  await go(user, "Brief");
  expect(texts("Open decisions")).toContain("Not decided: Which phones the app must support");
});

test("an item without a question can get a question and a decision", async () => {
  const result: AnalysisResponse = { ...complete, questions: complete.questions.slice(0, 1) };
  const user = await openResult(result, "Questions");
  expect(topic("REQ-009").getByRole("heading").textContent).toBe("Which phones the app must support");
  await user.click(topic("REQ-009").getByRole("button", { name: "Write question REQ-009" }));
  await user.keyboard("Which phones do visitors use?");
  expect(message()).toMatch(/\n2\. Which phones do visitors use\?$/);
  expect(topic("REQ-009").getByText("Question added by you")).toBeTruthy();
  await record(user, "REQ-009", "Excluded", "No phones");
  expect(screen.getByText("Recorded by you without a client reply, not verified")).toBeTruthy();
  expect(message()).not.toContain("Which phones");
  await go(user, "Brief");
  expect(texts("Exclusions (not part of the project)")).toContain("No phones");
});

test("reopening takes the line back and leaves other edits alone, and it can be decided again", async () => {
  const user = await openResult(complete, "Brief");
  await user.type(screen.getByDisplayValue("The app includes a map of the food stalls."), " Large.");
  await go(user, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Checklist");
  await user.click(screen.getByRole("checkbox", { name: /map of the food/ }));
  await user.click(screen.getByRole("button", { name: "DEC-001: open the decision" }));
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Decision DEC-001" }));
  await user.click(screen.getByRole("button", { name: "Reopen DEC-001" }));
  expect(screen.getByText(/Reopened, was required/)).toBeTruthy();
  expect(message()).toContain("Should the app run on iPhone");

  await go(user, "Checklist");
  expect(screen.queryByDisplayValue("Supports iPhone")).toBeNull();
  expect(screen.getByRole<HTMLProgressElement>("progressbar").value).toBe(1);
  await go(user, "Brief");
  expect(screen.queryByRole("region", { name: "Required by decisions you recorded" })).toBeNull();
  expect(texts("Open decisions")).toContain("Not decided: Which phones the app must support");
  expect(screen.getByDisplayValue("The app includes a map of the food stalls. Large.")).toBeTruthy();

  await go(user, "Questions");
  await user.click(screen.getByRole("button", { name: "Decide DEC-001 again" }));
  await fill(user, "Q-002", "Optional", "Supports Android");
  await go(user, "Brief");
  expect(texts("Optional")).toEqual(["A countdown to the opening is shown.", "Supports Android"]);
});

test("rewording an open item and then deciding it shows both, until the user chooses", async () => {
  const user = await openResult(complete, "Brief");
  await user.type(screen.getByDisplayValue("Not decided: Which phones the app must support"), "!");
  await go(user, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Brief");
  expect(screen.getByText("Lines that need your choice: 1.")).toBeTruthy();
  expect(screen.getByDisplayValue("Not decided: Which phones the app must support!")).toBeTruthy();
  expect(screen.getByDisplayValue("Supports iPhone")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Use the decision instead" }));
  expect(screen.queryByDisplayValue(/Which phones/)).toBeNull();
  // Reopening must still bring the open item back.
  await go(user, "Questions");
  await user.click(screen.getByRole("button", { name: "Reopen DEC-001" }));
  await go(user, "Brief");
  expect(texts("Open decisions")).toContain("Not decided: Which phones the app must support");
});

test("a reworded decision line survives a change of the decision, and is flagged", async () => {
  const user = await openResult(complete, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Brief");
  await user.type(screen.getByDisplayValue("Supports iPhone"), " 15");
  await go(user, "Questions");
  await user.click(screen.getByRole("button", { name: "Edit DEC-001" }));
  await fill(user, "Q-002", "Optional", "Supports Android");
  await go(user, "Brief");
  expect(screen.getByDisplayValue("Supports iPhone 15")).toBeTruthy();
  expect(screen.getByText(/It now reads “Supports Android” \(Optional\)/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Use the decision’s text" }));
  expect(texts("Optional")).toContain("Supports Android");
  expect(screen.queryByText(/need your choice/)).toBeNull();
});

test("a reworded line of a reopened decision is kept, flagged and left out of the counts", async () => {
  const user = await openResult(complete, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Checklist");
  await user.type(screen.getByDisplayValue("Supports iPhone"), " 15");
  await user.click(screen.getByRole("checkbox", { name: /Supports iPhone/ }));
  await go(user, "Questions");
  await user.click(screen.getByRole("button", { name: "Reopen DEC-001" }));
  await go(user, "Checklist");
  expect(screen.getByDisplayValue("Supports iPhone 15")).toBeTruthy();
  expect(screen.getByRole<HTMLProgressElement>("progressbar").max).toBe(2);
  expect(screen.getByText("Not counted until you choose: 1")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Keep it as my own line" }));
  expect(texts("Added by you")).toEqual(["Supports iPhone 15"]);
  expect(screen.getByText("Added by you, not verified")).toBeTruthy();
  expect(screen.getByRole<HTMLProgressElement>("progressbar").max).toBe(2);
});

test("a line that repeats a decision is flagged as a duplicate", async () => {
  const user = await openResult(complete, "Checklist");
  await user.click(screen.getByRole("button", { name: "Add a line to Added by you" }));
  await user.keyboard("supports iPhone.");
  await go(user, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Checklist");
  expect(screen.getByText(/says the same as the line from DEC-001/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Remove this line" }));
  expect(screen.queryByDisplayValue("supports iPhone.")).toBeNull();
  expect(screen.getByDisplayValue("Supports iPhone")).toBeTruthy();
});

test("reset restores the generated lines and keeps recorded decisions", async () => {
  const user = await openResult(complete, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await go(user, "Brief");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reset" }).disabled).toBe(true);
  await user.type(screen.getByDisplayValue("Supports iPhone"), "!");
  await user.click(screen.getByRole("button", { name: "Remove: A countdown to the opening is shown." }));
  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(vi.mocked(window.confirm).mock.lastCall![0]).toMatch(/Recorded decisions stay/);
  expect(screen.getByDisplayValue("Supports iPhone")).toBeTruthy();
  expect(screen.getByDisplayValue("A countdown to the opening is shown.")).toBeTruthy();
});

test("the message is copied exactly as shown, with edited wording and without settled questions", async () => {
  const user = await openResult(complete, "Questions");
  await user.click(topic("Q-002").getByRole("button", { name: "Edit question Q-002" }));
  const box = topic("Q-002").getByLabelText("Question to send");
  await user.clear(box);
  await user.type(box, "Which phones, please? 📱");
  expect(topic("Q-002").getByText("Question edited by you")).toBeTruthy();
  expect(topic("Q-002").getByText(`Original AI question: ${complete.questions[1]!.question}`)).toBeTruthy();
  await record(user, "Q-003", "Required", "On 1 June");
  await user.click(screen.getByRole("checkbox", { name: "Quote the client’s own words" }));
  await user.click(screen.getByRole("button", { name: "Copy open questions" }));
  const copied = await navigator.clipboard.readText();
  expect(copied).toBe(message());
  expect(copied).toContain("2. Which phones, please? 📱");
  expect(copied).toContain("You wrote: “It must work without internet”");
  expect(copied).not.toMatch(/When is the festival|REQ-|P1/);
  await user.click(topic("Q-002").getByRole("button", { name: "Restore the original question" }));
  expect(message()).toContain(complete.questions[1]!.question);
});

test("typed markup is only ever text", async () => {
  const user = await openResult(complete, "Questions");
  const markup = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  await addReply(user, "Q-002", markup);
  await record(user, "Q-002", "Required", markup);
  for (const tab of ["Brief", "Checklist", "Questions"]) {
    await go(user, tab);
    expect(document.querySelector("img, main script")).toBeNull();
    expect(document.body.textContent).toContain(markup);
  }
});

test("an unfinished form survives switching tabs and counts as unsaved work", async () => {
  const user = await openResult(complete, "Questions");
  expect(asksBeforeLeaving()).toBe(false);
  await user.click(topic("Q-002").getByRole("button", { name: "Record a decision for Q-002" }));
  expect(asksBeforeLeaving()).toBe(false);
  await user.type(topic("Q-002").getByLabelText(/^Your reading/), "Half a thought");
  await go(user, "Brief");
  expect(asksBeforeLeaving()).toBe(true);
  await go(user, "Questions");
  expect(topic("Q-002").getByLabelText<HTMLTextAreaElement>(/^Your reading/).value).toBe("Half a thought");
  await user.click(topic("Q-002").getByRole("button", { name: "Cancel" }));
  expect(asksBeforeLeaving()).toBe(false);
});

test("a failed review can still be answered, without a brief", async () => {
  const user = await openResult(partial, "Questions");
  const id = document.querySelector(".topic")!.id.replace("topic-", "");
  await record(user, id, "Required", "Decided anyway");
  expect(screen.getAllByText(/This result has no brief or checklist/).length).toBeGreaterThan(0);
  await go(user, "Brief");
  expect(screen.getByText(/There is no brief/)).toBeTruthy();
  await go(user, "Requirements");
  expect(screen.getByRole("button", { name: "Confirmed 0" })).toBeTruthy();
});

test("a requirement leads to its question or decision", async () => {
  const user = await openResult(complete);
  await user.click(screen.getByRole("button", { name: "Record a decision for REQ-004" }));
  expect(document.activeElement).toBe(document.getElementById("topic-Q-001"));
});

test("a new analysis starts without earlier replies or decisions", async () => {
  const user = await openResult(complete, "Questions");
  await record(user, "Q-002", "Required", "Supports iPhone");
  await user.click(screen.getByRole("button", { name: "Edit request" }));
  await submit(user, complete.original_text);
  await screen.findByRole("tab", { name: /^Understand/, selected: true });
  await go(user, "Questions");
  expect(screen.queryByRole("region", { name: "Decision DEC-001" })).toBeNull();
});
