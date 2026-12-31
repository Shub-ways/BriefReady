// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import { briefMarkdown, checklistMarkdown } from "./lib/exports";
import { segmentText } from "./lib/text";
import { briefItems, checklistItems } from "./lib/workingCopy";
import { complete, openResult, setUpDom } from "./test/app";

setUpDom();

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test("editing cannot change the analysis, even by accident", async () => {
  const before = JSON.stringify(complete);
  const frozen = deepFreeze(structuredClone(complete)); // Any write would throw.
  const user = await openResult(frozen, "Checklist");
  await user.click(screen.getAllByRole("checkbox")[0]!);
  await user.type(screen.getAllByRole("textbox")[0]!, " x");
  await user.click(screen.getAllByRole("button", { name: /^Remove/ })[1]!);
  expect(JSON.stringify(frozen)).toBe(before);
  const items = deepFreeze(briefItems(frozen));
  expect(briefMarkdown(items, frozen.questions, frozen)).toContain("REQ-001");
});

test("lines added before and after switching tabs stay independent", async () => {
  const user = await openResult(complete, "Checklist");
  const add = () => screen.getByRole("button", { name: "Add a line to Added by you" });
  await user.click(add());
  await user.keyboard("First");
  await user.click(screen.getByRole("tab", { name: "Brief" }));
  await user.click(screen.getByRole("tab", { name: "Checklist" }));
  await user.click(add());
  await user.keyboard("Second");
  const added = within(screen.getByRole("region", { name: "Added by you" }));
  const values = added.getAllByRole<HTMLTextAreaElement>("textbox").map((t) => t.value);
  expect(values).toEqual(["First", "Second"]);
});

test("background facts are kept apart from requirements in the brief and its export", async () => {
  await openResult(complete, "Brief");
  const facts = within(screen.getByRole("region", { name: "Background and limits" }));
  expect(facts.getByDisplayValue("The mobile signal at the festival site is poor.")).toBeTruthy();
  const work = within(screen.getByRole("region", { name: "Confirmed requirements" }));
  expect(work.queryByDisplayValue(/signal/)).toBeNull();
  const text = briefMarkdown(briefItems(complete), [], complete);
  expect(text).toMatch(/## Background and limits\n\n- The mobile signal/);
});

test("exports of a partial result say so", () => {
  const message = "Items removed because the AI review found no support: 1.";
  const result: AnalysisResponse = {
    ...complete,
    state: "partial",
    issues: [{ stage: "review", code: "claim_rejected", message }],
  };
  for (const text of [
    briefMarkdown(briefItems(result), [], result),
    checklistMarkdown(checklistItems(result), result),
  ]) {
    expect(text).toContain("**Partial analysis.**");
    expect(text).toContain(message);
    expect(text.indexOf("Partial")).toBeLessThan(text.indexOf("## "));
  }
  expect(briefMarkdown(briefItems(complete), [], complete)).not.toContain("Partial");
});

test("exports say when generated lines were removed or emptied", () => {
  const items = briefItems(complete);
  const emptied = items.slice(1).map((item, i) => (i === 0 ? { ...item, text: " " } : item));
  expect(briefMarkdown(emptied, [], complete)).toContain("2 generated lines were removed");
  expect(briefMarkdown(items, [], complete)).not.toContain("removed");
});

test("exported text cannot turn into HTML, links or images", () => {
  const [item] = briefItems(complete);
  const text = "\\<img src=x> ![pixel](http://example.com/x) [link](http://example.com)";
  const exported = briefMarkdown([{ ...item!, text }], [], complete);
  expect(exported).toContain(
    "\\\\\\<img src=x> !\\[pixel](http://example.com/x) \\[link](http://example.com)",
  );
});

test("the source panel does not promise to detect omissions", async () => {
  await openResult(complete);
  expect(screen.getByText(/BriefReady cannot detect omissions/)).toBeTruthy();
});

test("segments always rebuild the text and match code-point slices", () => {
  const alphabet = ["a", " ", "\n", "👋", "👩‍💻", "é", "e\u0301", "हि", "🇮🇳", "<"];
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 500; round++) {
    const text = Array.from({ length: 1 + random(40) }, () => alphabet[random(10)]).join("");
    const points = [...text];
    const citations = Array.from({ length: 1 + random(5) }, (_, i) => {
      const start = random(points.length);
      const end = start + 1 + random(points.length - start);
      return { key: `${i}`, evidence: { start, end, quote: points.slice(start, end).join("") } };
    });
    const segments = segmentText(text, citations);
    expect(segments.map((s) => s.text).join("")).toBe(text);
    for (const { key, evidence } of citations) {
      const covered = segments.filter((s) => s.keys.includes(key)).map((s) => s.text);
      expect(covered.join("")).toBe(evidence.quote);
    }
  }
});
