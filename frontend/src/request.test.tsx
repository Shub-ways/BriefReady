// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { EXAMPLES } from "./lib/examples";
import {
  analyzeButton,
  complete,
  consentBox,
  deferred,
  failWith,
  mockApi,
  open,
  partial,
  reply,
  requestBox,
  setUpDom,
  submit,
} from "./test/app";

setUpDom();

test.each(["", "  \n\u200b "])("blank text %j is not sent", async (text) => {
  const sent = mockApi(reply(complete));
  const user = open();
  if (text) {
    await user.click(requestBox());
    await user.paste(text);
  }
  await user.click(consentBox());
  await user.click(analyzeButton());
  expect(screen.getByText("Paste or type the client's request first.")).toBeTruthy();
  expect(document.activeElement).toBe(requestBox());
  expect(sent).toEqual([]);
});

test("counts code points like the backend and enforces the limit", async () => {
  const sent = mockApi(reply(complete));
  const user = open();
  await user.click(requestBox());
  await user.paste("👋".repeat(20_000));
  expect(screen.getByText("20,000 / 20,000 characters")).toBeTruthy();
  await user.paste("ab");
  expect(screen.getByText("Shorten the request by 2 characters.")).toBeTruthy();
  await user.click(consentBox());
  await user.click(analyzeButton());
  expect(sent).toEqual([]);
});

test("nothing is sent without consent, and consent covers one submission", async () => {
  const sent = mockApi(failWith("PROVIDER_TIMEOUT", 504));
  const user = open();
  await user.click(requestBox());
  await user.paste("A shop");
  await user.click(analyzeButton());
  expect(sent).toEqual([]);
  expect(screen.getByText("Tick this box to analyze the request.")).toBeTruthy();

  await user.click(consentBox());
  await user.click(analyzeButton());
  await screen.findByText("Google Gemini took too long to respond");
  expect(sent).toEqual(["A shop"]);
  expect(consentBox().checked).toBe(false);

  await user.click(analyzeButton());
  expect(sent).toHaveLength(1);
});

test("the request is sent exactly as entered", async () => {
  const sent = mockApi(failWith("INTERNAL_ERROR", 500));
  const user = open();
  await submit(user, "  A shop 👋\n\n");
  expect(sent).toEqual(["  A shop 👋\n\n"]);
});

test("examples are labelled synthetic and do not call the API", async () => {
  const sent = mockApi(reply(complete));
  const user = open();
  expect(screen.getByText(/Synthetic requests written for this demo/)).toBeTruthy();
  for (const example of EXAMPLES) {
    await user.click(screen.getByRole("button", { name: new RegExp(example.title) }));
    expect(requestBox().value).toBe(example.text);
  }
  expect(sent).toEqual([]);
  expect(consentBox().checked).toBe(false);
});

test("an example replaces the user's own text only if they agree", async () => {
  mockApi(reply(complete));
  const user = open();
  await user.type(requestBox(), "Mine");
  vi.mocked(window.confirm).mockReturnValue(false);
  await user.click(screen.getByRole("button", { name: /Candle shop/ }));
  expect(requestBox().value).toBe("Mine");
});

test("clear empties the editor", async () => {
  mockApi(reply(complete));
  const user = open();
  await user.type(requestBox(), "Mine");
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(requestBox().value).toBe("");
});

test("only one analysis can run at a time", async () => {
  const pending = deferred();
  const sent = mockApi(() => pending.promise);
  const user = open();
  await submit(user, complete.original_text);
  expect(screen.getByText("Analyzing the request…")).toBeTruthy();
  expect(analyzeButton().hasAttribute("disabled")).toBe(true);
  // Submitting the form directly skips the disabled button.
  const form = requestBox().form!;
  form.requestSubmit();
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(sent).toHaveLength(1);
  pending.resolve(Response.json(complete));
  await screen.findByRole("tablist");
});

test("cancelling stops waiting, is honest about it, and ignores a late response", async () => {
  const [first, second] = [deferred(), deferred()];
  const signals: AbortSignal[] = [];
  mockApi((_, signal) => {
    signals.push(signal);
    return signals.length === 1 ? first.promise : second.promise;
  });
  const user = open();
  await submit(user, partial.original_text);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(signals[0]!.aborted).toBe(true);
  expect(screen.getByText(/may already have reached Google/)).toBeTruthy();

  await submit(user, complete.original_text);
  first.resolve(Response.json(partial)); // The cancelled one answers while the second runs.
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole("tablist")).toBeNull();
  second.resolve(Response.json(complete));
  expect(await screen.findByRole("heading", { name: "Results" })).toBeTruthy();
});

test.each([
  ["PROVIDER_NOT_CONFIGURED", 503, "AI analysis is not set up on this server"],
  ["PROVIDER_RATE_LIMITED", 503, "The Google Gemini limit or quota was reached"],
  ["PROVIDER_UNAVAILABLE", 502, "Google Gemini is unavailable"],
  ["PROVIDER_REFUSED", 502, "Google Gemini declined this request"],
  ["NO_REQUIREMENTS_FOUND", 422, "No project requirements were found"],
  ["SERVER_BUSY", 503, "The server is busy with other analyses"],
  ["A_FUTURE_CODE", 500, "Something went wrong on the server"],
])("%s has its own message and is not retried", async (code, status, title) => {
  const sent = mockApi(failWith(code, status));
  const user = open();
  await submit(user, "A shop");
  expect(await screen.findByText(title)).toBeTruthy();
  expect(requestBox().value).toBe("A shop");
  expect(sent).toHaveLength(1);
});

test("a rate limit says when to try again", async () => {
  mockApi(failWith("RATE_LIMITED", 429, { "Retry-After": "42" }));
  const user = open();
  await submit(user, "A shop");
  expect(await screen.findByText(/Try again in 42 seconds/)).toBeTruthy();
});

test.each([
  ["network failure", () => Promise.reject(new TypeError("failed"))],
  ["proxy error page", async () => new Response("<html>", { status: 502 })],
])("a %s says that the server is unreachable", async (_, handler) => {
  mockApi(handler);
  const user = open();
  await submit(user, "A shop");
  expect(await screen.findByText("The BriefReady server could not be reached")).toBeTruthy();
});

test("a timeout is reported as a timeout", async () => {
  mockApi(async () => {
    throw new DOMException("", "TimeoutError");
  });
  const user = open();
  // Only the analysis passes a timeout this long; the health check keeps its own.
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
  await submit(user, "A shop");
  expect(await screen.findByText("The analysis took too long")).toBeTruthy();
});

test("a result with misplaced quotes or for other text is discarded", async () => {
  const shifted = structuredClone(complete);
  const record = shifted.requirements[0];
  if (record.status === "missing") throw new Error("unexpected fixture");
  record.evidence[0].start += 1;
  record.evidence[0].end += 1;
  mockApi(reply(shifted));
  const user = open();
  await submit(user, complete.original_text);
  await screen.findByText("The server sent a result that could not be verified");

  await submit(user, "Different text"); // Answered with a result for the fixture text.
  await waitFor(() =>
    expect(screen.getByText("The server sent a result that could not be verified")).toBeTruthy(),
  );
  expect(screen.queryByRole("tablist")).toBeNull();
});
