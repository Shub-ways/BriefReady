import { expect, test } from "vitest";
import { toUtf16Range } from "./offsets";

function sliceBy(text: string, start: number, end: number) {
  const range = toUtf16Range(text, { start, end });
  return text.slice(range.start, range.end);
}

test("matches the backend's code-point offsets after an emoji", () => {
  // Same text and offsets as backend/tests/test_contracts.py.
  const text = "Hi 👋 we need a shop.\r\nNo blog. Make it modern.";
  expect(sliceBy(text, 5, 19)).toBe("we need a shop");
  expect(text.slice(5, 19)).not.toBe("we need a shop");
});

test.each([
  ["ASCII", "abc", 1, 2, "b"],
  ["whole text", "a👋", 0, 2, "a👋"],
  ["combining mark", "e\u0301x", 2, 3, "x"],
  ["joined emoji", "👩‍💻x", 3, 4, "x"],
  ["Devanagari", "हिन्दी x", 7, 8, "x"],
])("handles %s", (_, text, start, end, expected) => {
  expect(sliceBy(text, start, end)).toBe(expected);
});

test.each([
  [0, 4],
  [4, 5],
  [2, 2],
  [2, 1],
  [-1, 1],
])("rejects the invalid range %i-%i", (start, end) => {
  expect(() => toUtf16Range("a👋b", { start, end })).toThrow(RangeError);
});
