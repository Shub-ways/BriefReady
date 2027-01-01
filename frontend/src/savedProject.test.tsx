// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { EXAMPLE, EXAMPLE_LABEL } from "./lib/example";
import { FILE_LABEL } from "./lib/origin";
import { projectText } from "./lib/project";
import {
  complete,
  consentBox,
  deferred,
  failWith,
  mockApi,
  open,
  openResult,
  reply,
  requestBox,
  setUpDom,
  submit,
  type User,
  goTo,
} from "./test/app";
import { decide, edit, newProject } from "./test/project";

setUpDom();

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const tab = (user: User, name: string) => goTo(user, name);
const bar = () => document.querySelector(".origin-bar")?.textContent?.trim() ?? null;
const title = () => screen.getByRole("heading", { level: 2, name: /esults/ }).textContent;

const failure = () => document.querySelector(".notice.error");

const noServer = () => mockApi(() => Promise.reject(new TypeError("blocked")));

async function openExample() {
  const user = open();
  await user.click(button("Explore the saved example"));
  return user;
}

async function pick(user: User, content: string, name = "briefready-project.json") {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await user.upload(input, new File([content], name, { type: "application/json" }));
}

/** Collects downloads: file name and content. */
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

async function save(user: User, files: ReturnType<typeof catchDownloads>) {
  await user.click(button("Save project"));
  await user.click(button("Download project file"));
  const file = files.at(-1)!;
  return { name: file.name, text: await file.blob.text() };
}

const savedText = (project = newProject(complete)) => projectText(project, "2027-01-01T00:00:00Z");

/** One settled question, one own line and one tick. */
function workedOn() {
  let p = newProject(complete);
  const topicId = complete.questions[0]!.id;
  p = decide(p, { type: "add-reply", topicId });
  p = decide(p, { type: "edit-reply", id: "REPLY-001", text: "Both phones, please." });
  p = decide(p, {
    type: "draft",
    topicId,
    draft: {
      decisionId: null, requirementIds: [...complete.questions[0]!.requirement_ids],
      outcome: "required", text: "iPhone and Android", condition: "", replyIds: ["REPLY-001"],
    },
  });
  p = decide(p, { type: "record", topicId });
  p = edit(p, "checklist", { type: "toggle", key: p.work.checklist[0]!.key });
  return p;
}

test("the example works without the analysis API and stays labelled everywhere", async () => {
  const sent = noServer();
  const files = catchDownloads();
  const user = await openExample();
  expect(title()).toBe("Results of the saved example");
  expect(screen.getByText(/It is one selected case/)).toBeTruthy();
  for (const name of ["Requirements", "Questions", "Brief", "Checklist"]) {
    await tab(user, name);
    expect(bar()).toBe(EXAMPLE_LABEL);
    if (name === "Brief" || name === "Checklist") await user.click(button("Download .md"));
    if (name === "Questions") {
      await user.click(button("Open questions .md"));
      await user.click(button("Decision record .md"));
      expect(document.querySelector(".message-text")!.textContent).toMatch(/^\[Saved example — not live AI analysis\]\n1\. /);
    }
  }
  expect(files.map((f) => f.name)).toEqual([
    "briefready-saved-example-open-questions.md", "briefready-saved-example-decision-record.md",
    "briefready-saved-example-brief.md", "briefready-saved-example-checklist.md",
  ]);
  for (const { blob } of files) {
    expect((await blob.text()).split("\n")[2]).toContain(`**${EXAMPLE_LABEL}.**`);
  }
  expect(sent).toEqual([]);
});

test("sample replies are marked as made up wherever they appear", async () => {
  noServer();
  const files = catchDownloads();
  const user = await openExample();
  await tab(user, "Questions");
  await user.click(button("Add the made-up sample reply to Q-004"));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Made-up sample reply REPLY-001").value).toBe("Please have it ready by 1 June.");
  expect(screen.queryByRole("button", { name: "Add the made-up sample reply to Q-004" })).toBeNull();
  await user.click(button("Record a decision for Q-004"));
  const form = screen.getByRole("form", { name: "New decision for Q-004" });
  expect(within(form).getByText(/made-up sample/)).toBeTruthy();
  await user.click(within(form).getByRole("radio", { name: /^Required/ }));
  await user.type(within(form).getByLabelText(/Your reading/), "Ready by 1 June.");
  await user.click(within(form).getByRole("button", { name: "Record decision" }));
  await tab(user, "Brief");
  expect(screen.getAllByText("Recorded by you from a made-up sample reply (REPLY-001), not verified")).toHaveLength(2);
  await user.click(button("Download .md"));
  const text = await files[0]!.blob.text();
  expect(text).toContain("Made-up sample reply REPLY-001:");
  expect(text).not.toContain("as entered by the user:");
});

test("a live result has no saved label and no sample replies", async () => {
  await openResult(complete, "Questions");
  expect(bar()).toBeNull();
  expect(title()).toBe("Results");
  expect(screen.queryByRole("button", { name: /sample reply/ })).toBeNull();
});

test("a failed live request never brings up the example", async () => {
  mockApi(failWith("PROVIDER_UNAVAILABLE", 502));
  const user = open();
  await submit(user, "Make me an app");
  await waitFor(() => expect(failure()).toBeTruthy());
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(bar()).toBeNull();
});

test("a live request that fails over the example says what is still on screen", async () => {
  const sent = mockApi(failWith("PROVIDER_UNAVAILABLE", 502));
  const user = await openExample();
  await user.click(button("Edit request"));
  expect(consentBox().checked).toBe(false);
  await submit(user, "Make me an app");
  await waitFor(() => expect(failure()?.textContent).toContain("Below is still the saved example. It is not a result of this request."));
  expect(bar()).toBe(EXAMPLE_LABEL);
  expect(sent).toEqual(["Make me an app"]);
});

test("a live result after the example loses the label", async () => {
  mockApi(reply(complete));
  const user = await openExample();
  await user.click(button("Edit request"));
  await submit(user, complete.original_text);
  await waitFor(() => expect(bar()).toBeNull());
  expect(title()).toBe("Results");
});

test("work is saved after a warning, and opens again without any request", async () => {
  const sent = noServer();
  const files = catchDownloads();
  const user = await openExample();
  await user.click(screen.getAllByRole("checkbox", { name: /Reviewed by you/ })[0]!);
  await tab(user, "Questions");
  await user.click(button("Add the made-up sample reply to Q-001"));
  await tab(user, "Checklist");
  await user.click(screen.getAllByRole("checkbox", { name: /^Done/ })[0]!);
  expect(document.querySelector(".save-state")!.textContent).toMatch(/not downloaded/);

  await user.click(button("Save project"));
  expect(screen.getByRole("group", { name: /contains client text/ }).textContent).toMatch(/original request, and every reply.*not encrypted/);
  expect(files).toHaveLength(0);
  await user.click(button("Cancel"));
  const { name, text } = await save(user, files);
  expect(name).toBe("briefready-saved-example-project.json");
  expect(document.querySelector(".save-state")!.textContent).toBe("Your changes are in the project file.");

  // Everything is saved, so nothing is asked.
  await pick(user, text);
  await waitFor(() => expect(bar()).toBe(`${EXAMPLE_LABEL} (opened from a project file)`));
  expect(window.confirm).not.toHaveBeenCalled();
  expect(title()).toBe("Results of the saved example");
  expect(screen.getAllByRole<HTMLInputElement>("checkbox", { name: /Reviewed by you/ })[0]!.checked).toBe(true);
  await tab(user, "Questions");
  expect(screen.getByLabelText("Made-up sample reply REPLY-001")).toBeTruthy();
  await tab(user, "Checklist");
  expect(screen.getAllByRole<HTMLInputElement>("checkbox", { name: /^Done/ })[0]!.checked).toBe(true);
  expect(sent).toEqual([]);
});

test("an opened project is labelled, and its decisions can be reopened", async () => {
  noServer();
  const files = catchDownloads();
  const user = open();
  await pick(user, savedText(workedOn()));
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
  expect(title()).toBe("Results from the project file");
  expect(screen.getByText(/does not show who made the file/)).toBeTruthy();
  await tab(user, "Questions");
  await user.click(button("Reopen DEC-001"));
  expect(screen.getByText(/Reopened, was required/)).toBeTruthy();
  expect(screen.getByText("History of decisions (2)")).toBeTruthy();
  await tab(user, "Brief");
  await user.click(button("Download .md"));
  expect(files[0]!.name).toBe("briefready-brief.md");
  const text = await files[0]!.blob.text();
  expect(text).toContain(`**${FILE_LABEL}.**`);
  expect(text).toContain("Reopened. It was required before.");
});

test("a file that falsely calls itself the saved example is exposed", async () => {
  noServer();
  const user = open();
  await pick(user, savedText().replace('"origin": "live-analysis"', '"origin": "saved-example"'));
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
  expect(screen.getByText(/calls itself BriefReady.s saved example, but its analysis is a different/)).toBeTruthy();
});

test("a bad file leaves unsaved work exactly as it was", async () => {
  noServer();
  const user = await openExample();
  await tab(user, "Questions");
  await user.click(button("Add the made-up sample reply to Q-001"));
  const before = document.querySelector("#tab-panel")!.innerHTML;
  for (const content of ["{", "{}", savedText().replace('"version": 1', '"version": 2'), savedText().replace('"version": 1', '"version": 0'), savedText().replace('  "version": 1,\n', ""), savedText().replace('"quote": "', '"quote": "x')]) {
    await pick(user, content);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/The project file was not opened.*Your current work has not changed/);
    expect(document.querySelector("#tab-panel")!.innerHTML).toBe(before);
    expect(bar()).toBe(EXAMPLE_LABEL);
  }
  expect(window.confirm).not.toHaveBeenCalled();
});

test("replacing work needs a yes", async () => {
  noServer();
  const user = await openExample();
  await tab(user, "Questions");
  await user.click(button("Add the made-up sample reply to Q-001"));
  const confirm = vi.mocked(window.confirm).mockReturnValue(false);
  await pick(user, savedText());
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringContaining("unsaved replies, decisions")));
  expect(bar()).toBe(EXAMPLE_LABEL);
  expect(screen.getByLabelText("Made-up sample reply REPLY-001")).toBeTruthy();
  confirm.mockReturnValue(true);
  await pick(user, savedText());
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
});

test("own text and a live analysis are not replaced without asking", async () => {
  mockApi(reply(complete));
  const confirm = vi.mocked(window.confirm).mockReturnValue(false);
  const user = open();
  await user.type(requestBox(), "My own request");
  await user.click(button("Explore the saved example"));
  expect(requestBox().value).toBe("My own request");
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("the text in the editor"));
  await submit(user, complete.original_text);
  await screen.findByRole("tablist");
  await pick(user, savedText());
  await waitFor(() => expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("the current analysis")));
  expect(bar()).toBeNull();
});

test("nothing can be opened while an analysis is running", async () => {
  const answer = deferred();
  mockApi(() => answer.promise);
  const user = open();
  await submit(user, complete.original_text);
  expect(button("Explore the saved example")).toHaveProperty("disabled", true);
  expect(button("Open project file")).toHaveProperty("disabled", true);
  answer.resolve(Response.json(complete));
  await screen.findByRole("tablist");
  expect(bar()).toBeNull();
});

test("hostile text in a file is shown as text and causes no request", async () => {
  const sent = noServer();
  const evil = '<img src="https://evil.example/x" onerror="window.pwned=1"><script>window.pwned=1</script>[a](javascript:alert(1))';
  let p = workedOn();
  p = decide(p, { type: "edit-reply", id: "REPLY-001", text: evil });
  p = edit(p, "brief", { type: "edit", key: p.work.brief[0]!.key, text: evil });
  const p2 = { ...p, result: structuredClone(p.result) };
  p2.result.requirements[0]!.reason = evil;
  const user = open();
  await pick(user, savedText(p2));
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
  expect(screen.getByText(evil)).toBeTruthy();
  for (const name of ["Questions", "Brief", "Checklist"]) await tab(user, name);
  expect(document.querySelector("img, script, iframe, [href^='javascript']")).toBeNull();
  expect((window as { pwned?: number }).pwned).toBeUndefined();
  expect(sent).toEqual([]);
});

test("nothing is written to browser storage", async () => {
  noServer();
  const write = vi.spyOn(Storage.prototype, "setItem");
  const files = catchDownloads();
  const user = await openExample();
  const { text } = await save(user, files);
  await pick(user, text);
  await waitFor(() => expect(bar()).toMatch(/project file/));
  expect(write).not.toHaveBeenCalled();
  expect(document.cookie).toBe("");
});

test("a text box says when it is full", async () => {
  noServer();
  const user = await openExample();
  await tab(user, "Questions");
  await user.click(button("Add a client reply to Q-003"));
  const box = screen.getByLabelText<HTMLTextAreaElement>("Client’s reply REPLY-001");
  expect(box.maxLength).toBe(20_000);
  fireEvent.change(box, { target: { value: "x".repeat(20_000) } });
  expect(screen.getByText(/This box is full at 20,000 characters/)).toBeTruthy();
});

test("the example's own text needs no question before it is replaced", async () => {
  noServer();
  const user = await openExample();
  await pick(user, savedText());
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
  expect(window.confirm).not.toHaveBeenCalled();
  expect(EXAMPLE.original_text).not.toBe(complete.original_text);
});

test("copied questions say where they come from", async () => {
  mockApi(reply(complete));
  const user = open();
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const copyBoth = async () => {
    await tab(user, "Questions");
    await user.click(screen.getAllByRole("button", { name: /^Copy question/ })[0]!);
    await user.click(button(/^Copy (all|open) questions$/));
    return write.mock.calls.splice(0).map(([text]) => text.split("\n")[0]);
  };
  await user.click(button("Explore the saved example"));
  expect(await copyBoth()).toEqual([`[${EXAMPLE_LABEL}]`, `[${EXAMPLE_LABEL}]`]);
  await pick(user, savedText());
  await waitFor(() => expect(bar()).toBe(FILE_LABEL));
  expect(await copyBoth()).toEqual([`[${FILE_LABEL}]`, `[${FILE_LABEL}]`]);
  await user.click(button("Edit request"));
  await submit(user, complete.original_text);
  await waitFor(() => expect(bar()).toBeNull());
  const { question } = complete.questions[0]!;
  expect(await copyBoth()).toEqual([question, `1. ${question}`]);
});
