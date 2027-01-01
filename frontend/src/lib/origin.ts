import { EXAMPLE_FACTS, EXAMPLE_LABEL } from "./example";

/** Where the analysis on screen came from. It decides the labels, and nothing else. */
export interface Origin {
  source: "live" | "example" | "file";
  /** The analysis equals this app's own copy of the saved example. Never taken from a file. */
  isExample: boolean;
  /** A file calls itself the saved example, but its analysis is a different one. */
  isFalseExample: boolean;
}

export const LIVE: Origin = { source: "live", isExample: false, isFalseExample: false };
export const SAVED_EXAMPLE: Origin = { source: "example", isExample: true, isFalseExample: false };

export const FILE_LABEL = "Opened from a project file — not a fresh analysis";

export const FILE_LIMITS =
  "BriefReady checked the format of the file and that every quote is in the request text it " +
  "contains. That does not show who made the file, whether its AI labels are genuine, or whether " +
  "anything in it is correct.";

/** The label that stays on screen and goes into every export. A live result has none. */
export function originLabel(origin: Origin): string | null {
  if (origin.isExample) {
    return origin.source === "file" ? `${EXAMPLE_LABEL} (opened from a project file)` : EXAMPLE_LABEL;
  }
  return origin.source === "file" ? FILE_LABEL : null;
}

/** Plain text to copy. Pasted elsewhere, it still says that it is not from a fresh analysis. */
export function withLabel(origin: Origin, text: string): string {
  const label = originLabel(origin);
  return label && text ? `[${label}]\n${text}` : text;
}

/** The first lines of every export, so that a file on its own still says what it is. */
export function originNote(origin: Origin): string | null {
  const notes = [
    ...(origin.isExample ? [`**${EXAMPLE_LABEL}.** ${EXAMPLE_FACTS}`] : []),
    ...(origin.source === "file" ? [`**${FILE_LABEL}.** ${FILE_LIMITS}`] : []),
  ];
  return notes.length ? notes.join("\n\n") : null;
}

export function exportName(origin: Origin, name: string): string {
  return `briefready-${origin.isExample ? "saved-example-" : ""}${name}`;
}
