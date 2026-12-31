import type { Evidence } from "../contracts/generated";
import { toUtf16Range } from "../contracts/offsets";

/** Same as MAX_ORIGINAL_TEXT_LENGTH in the backend. */
export const MAX_CODE_POINTS = 20_000;

/** Counts like the backend: Unicode code points, not JavaScript string length. */
export function countCodePoints(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/** True if there is nothing visible, by the same Unicode categories as the backend. */
export function isBlank(text: string): boolean {
  return /^[\p{Z}\p{Cc}\p{Cf}]*$/u.test(text);
}

export interface Citation {
  key: string;
  evidence: Evidence;
}

export interface Segment {
  text: string;
  /** Keys of every citation that covers this piece of text. */
  keys: string[];
}

/** Splits the text at every citation boundary, so overlapping quotes can all be shown. */
export function segmentText(text: string, citations: Citation[]): Segment[] {
  const ranges = citations.map(({ key, evidence }) => ({ key, ...toUtf16Range(text, evidence) }));
  const cuts = new Set([0, text.length]);
  for (const range of ranges) cuts.add(range.start).add(range.end);
  const points = [...cuts].sort((a, b) => a - b);
  return points.slice(1).map((end, index) => {
    const start = points[index]!;
    return {
      text: text.slice(start, end),
      keys: ranges.filter((r) => r.start <= start && end <= r.end).map((r) => r.key),
    };
  });
}
