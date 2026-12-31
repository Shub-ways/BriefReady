import type { Evidence } from "./generated";

/**
 * Contract offsets count Unicode code points; JavaScript strings are indexed in
 * UTF-16 code units, where characters such as emoji take two. Convert before
 * calling slice(), or highlights drift after the first such character.
 *
 * `text` must be the response's original_text. Do not read it back from a
 * textarea, which rewrites CRLF line endings as LF.
 */
export function toUtf16Range(
  text: string,
  { start, end }: Pick<Evidence, "start" | "end">,
): { start: number; end: number } {
  let codePoint = 0;
  let unit = 0;
  let startUnit: number | undefined;

  for (const char of text) {
    if (codePoint === start) startUnit = unit;
    if (codePoint === end) break;
    codePoint += 1;
    unit += char.length;
  }

  if (startUnit === undefined || codePoint !== end || end <= start) {
    throw new RangeError(`Offsets ${start}-${end} do not fit the text`);
  }
  return { start: startUnit, end: unit };
}
