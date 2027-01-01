import type { AnalysisResponse, ProjectBrief } from "../contracts/generated";
import {
  type Decision,
  decisionLine,
  isFact,
  isSettled,
  type Outcome,
  OUTCOMES,
  settledIds,
} from "./decisions";
import { groupOf } from "./requirements";

/** An editable copy of one generated line. The analysis itself is never changed. */
export interface WorkingItem {
  key: string;
  /** The brief section or checklist group it is listed under. */
  group: string;
  text: string;
  /** The generated text, or null if the user added the line. */
  original: string | null;
  requirementIds: readonly string[];
  done: boolean;
  /** Set on lines that come from a decision the user recorded, not from the analysis. */
  decisionId?: string;
  /** A decision's line that the user removed. Kept, so that it does not come back by itself. */
  removed?: boolean;
  /** The conflict the user chose to live with. A different conflict is shown again. */
  accepted?: string;
}

export type WorkingAction =
  | { type: "edit"; key: string; text: string }
  | { type: "toggle"; key: string }
  | { type: "remove"; key: string }
  | { type: "add"; key: string; group: string }
  | { type: "reset"; items: WorkingItem[] }
  | { type: "sync"; lines: WorkingItem[] }
  /** `own` is where the line goes if nothing but the user stands behind it any more. */
  | { type: "accept"; key: string; conflict: Conflict; own: { key: string; group: string } }
  | { type: "adopt"; key: string; line: WorkingItem };

export function workingCopyReducer(items: WorkingItem[], action: WorkingAction): WorkingItem[] {
  switch (action.type) {
    case "edit":
      return items.map((i) => (i.key === action.key ? { ...i, text: action.text } : i));
    case "toggle":
      return items.map((i) => (i.key === action.key ? { ...i, done: !i.done } : i));
    case "remove":
      return items.flatMap((i) => {
        if (i.key !== action.key) return [i];
        return i.decisionId ? [{ ...i, removed: true }] : [];
      });
    case "add": {
      const { key, group } = action;
      return [...items, { key, group, text: "", original: null, requirementIds: [], done: false }];
    }
    case "reset":
      return action.items;
    case "sync":
      return withDecisions(items, action.lines);
    case "accept":
      return items.map((i) => (i.key === action.key ? accept(i, action) : i));
    case "adopt": {
      const { text, original, group, requirementIds } = action.line;
      return items.map((i) =>
        i.key === action.key ? { ...i, text, original, group, requirementIds, done: false } : i,
      );
    }
  }
}

/** A key for a line the user adds. Lines from an opened project file keep theirs. */
export function nextKey(items: readonly WorkingItem[]): string {
  let n = 1;
  while (items.some((item) => item.key === `added-${n}`)) n += 1;
  return `added-${n}`;
}

/** Who wrote the current text. User text has not been checked against the request. */
export function provenance(item: WorkingItem): "added" | "edited" | null {
  if (item.original === null) return "added";
  return item.text === item.original ? null : "edited";
}

export function isChanged(items: WorkingItem[], generated: WorkingItem[]): boolean {
  return (
    items.length !== generated.length ||
    items.some((item) => item.done || item.removed || provenance(item) !== null)
  );
}

const BACKGROUND = "background";
/** Apart from the confirmed requirements, because a recorded decision is not a confirmed one. */
export const DECIDED = "decided";
export const OPEN = "open_decisions";

export const BRIEF_SECTIONS = [
  { id: "objective", title: "Objective" },
  { id: "confirmed_requirements", title: "Confirmed requirements" },
  { id: DECIDED, title: "Required by decisions you recorded" },
  { id: BACKGROUND, title: "Background and limits" },
  { id: "exclusions", title: "Exclusions (not part of the project)" },
  { id: "conditional", title: "Conditional" },
  { id: "optional", title: "Optional" },
  { id: OPEN, title: "Open decisions" },
];

export const CHECKLIST_GROUPS = [
  { id: "required", title: "Required" },
  { id: "conditional", title: "Conditional: only if the condition is met" },
  { id: "optional", title: "Optional: not a commitment" },
  { id: "added", title: "Added by you" },
];

export function briefItems(result: AnalysisResponse): WorkingItem[] {
  const { brief } = result;
  if (!brief) return [];
  const facts = new Set(result.requirements.filter((r) => groupOf(r) === "facts").map((r) => r.id));
  return (Object.keys(brief) as (keyof ProjectBrief)[]).flatMap((section) =>
    brief[section].map((statement, index) => ({
      key: `${section}-${index}`,
      // The API lists background facts with the requirements. They are not work to deliver.
      group:
        section === "confirmed_requirements" &&
        statement.requirement_ids.every((id) => facts.has(id))
          ? BACKGROUND
          : section,
      text: statement.text,
      original: statement.text,
      requirementIds: statement.requirement_ids,
      done: false,
    })),
  );
}

export function checklistItems(result: AnalysisResponse): WorkingItem[] {
  return (result.checklist?.items ?? []).map((item) => ({
    key: item.id,
    group: item.modality,
    text: item.text,
    original: item.text,
    requirementIds: item.requirement_ids,
    done: false,
  }));
}

// --- Recorded decisions -----------------------------------------------------

const BRIEF_GROUP: Record<Exclude<Outcome, "unresolved">, string> = {
  required: DECIDED,
  optional: "optional",
  conditional: "conditional",
  excluded: "exclusions",
};

/** The lines that settled decisions add to the brief. Open ones add nothing. */
export function decidedBriefLines(
  result: AnalysisResponse,
  decisions: readonly Decision[],
): WorkingItem[] {
  if (!result.brief) return [];
  return decisions.flatMap((decision) => {
    if (decision.outcome === "unresolved") return [];
    const { outcome } = decision;
    const isBackground = outcome === "required" && isFact(decision, result.requirements);
    return [lineOf(decision, isBackground ? BACKGROUND : BRIEF_GROUP[outcome])];
  });
}

/** Like the generated checklist: exclusions and plain facts are not work to deliver. */
export function decidedChecklistLines(
  result: AnalysisResponse,
  decisions: readonly Decision[],
): WorkingItem[] {
  if (!result.checklist) return [];
  return decisions
    .filter((d) => isSettled(d) && d.outcome !== "excluded" && !isFact(d, result.requirements))
    .map((d) => lineOf(d, d.outcome));
}

function lineOf(decision: Decision, group: string): WorkingItem {
  const text = decisionLine(decision);
  return {
    key: decision.id,
    decisionId: decision.id,
    group,
    text,
    original: text,
    requirementIds: decision.requirementIds,
    done: false,
  };
}

/** Tells the user where a decision is listed. */
export function destination(result: AnalysisResponse, decision: Decision): string {
  if (!isSettled(decision)) return "The items stay open in the brief.";
  if (!result.brief) return "This result has no brief or checklist, so it appears only in the decision record.";
  const title = (groups: { id: string; title: string }[], [line]: WorkingItem[]) =>
    groups.find((g) => g.id === line?.group)?.title;
  const brief = title(BRIEF_SECTIONS, decidedBriefLines(result, [decision]));
  const checklist = title(CHECKLIST_GROUPS, decidedChecklistLines(result, [decision]));
  return `Listed in the brief under “${brief}”${
    checklist ? ` and in the checklist under “${checklist}”` : ", and not in the checklist"
  }.`;
}

const sameLine = (a: WorkingItem, b: WorkingItem) =>
  a.original === b.original &&
  a.group === b.group &&
  a.requirementIds.join() === b.requirementIds.join();

/**
 * Brings the lines that come from decisions up to date and leaves every other line alone.
 * A line the user reworded stays as it is, and findConflict() then reports the difference.
 */
export function withDecisions(items: WorkingItem[], lines: WorkingItem[]): WorkingItem[] {
  const kept = items.flatMap((item) => {
    if (!item.decisionId) return [item];
    const line = lines.find((l) => l.key === item.key);
    if (line && sameLine(item, line)) return [item];
    if (provenance(item) === "edited" && !item.removed) return [item];
    return line ? [line] : [];
  });
  return [...kept, ...lines.filter((line) => !kept.some((item) => item.key === line.key))];
}

export type Conflict =
  /** The user reworded an open item, and a decision now settles it. */
  | { kind: "settled"; decisionId: string; text: string }
  /** The user reworded a decision's line, and the decision changed afterwards. */
  | { kind: "changed"; decisionId: string; text: string; line: WorkingItem }
  /** The user reworded a decision's line, and the decision was reopened or deleted. */
  | { kind: "reopened"; decisionId: string; text: string }
  /** Another line says the same as a decision's line. */
  | { kind: "duplicate"; decisionId: string; text: string };

const signature = (conflict: Conflict) =>
  `${conflict.kind} ${conflict.decisionId} ${conflict.text}`;

function accept(
  item: WorkingItem,
  { conflict, own }: { conflict: Conflict; own: { key: string; group: string } },
): WorkingItem {
  // The line belongs to the user from now on, so a later decision cannot take it away.
  if (conflict.kind === "reopened") {
    const { decisionId: _, ...rest } = item;
    return { ...rest, ...own, original: null };
  }
  if (conflict.kind === "changed") {
    const { original, group, requirementIds } = conflict.line;
    return { ...item, original, group, requirementIds };
  }
  return { ...item, accepted: signature(conflict) };
}

export interface ShownLine {
  item: WorkingItem;
  conflict: Conflict | null;
}

/** What the working copy shows and exports: no removed or settled lines, conflicts marked. */
export function shownLines(
  items: readonly WorkingItem[],
  lines: readonly WorkingItem[],
  decisions: readonly Decision[],
): ShownLine[] {
  const settled = settledIds(decisions);
  const isSettledLine = (item: WorkingItem) =>
    item.group === OPEN && item.original !== null && item.requirementIds.every((i) => settled.has(i));
  return items
    .filter((item) => !item.removed && !(isSettledLine(item) && provenance(item) === null))
    .map((item) => {
      const conflict = isSettledLine(item)
        ? settledBy(item, decisions)
        : findConflict(item, items, lines);
      const isAccepted = conflict !== null && item.accepted === signature(conflict);
      return { item, conflict: isAccepted ? null : conflict };
    });
}

function settledBy(item: WorkingItem, decisions: readonly Decision[]): Conflict | null {
  const by = decisions.find((d) => d.requirementIds.includes(item.requirementIds[0]!));
  return by ? { kind: "settled", decisionId: by.id, text: decisionLine(by) } : null;
}

function findConflict(
  item: WorkingItem,
  items: readonly WorkingItem[],
  lines: readonly WorkingItem[],
): Conflict | null {
  if (item.decisionId) {
    const { decisionId } = item;
    const line = lines.find((l) => l.key === item.key);
    if (!line) return { kind: "reopened", decisionId, text: item.original ?? "" };
    if (!sameLine(item, line)) return { kind: "changed", decisionId, text: line.text, line };
  }
  const text = normalized(item.text);
  const twin = items.find(
    (other) =>
      other.decisionId &&
      !other.removed &&
      other.key !== item.key &&
      // Of two decisions that say the same, only the later one is marked.
      (!item.decisionId || items.indexOf(other) < items.indexOf(item)) &&
      normalized(other.text) === text,
  );
  return twin && text
    ? { kind: "duplicate", decisionId: twin.decisionId!, text: twin.text }
    : null;
}

const normalized = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, " ").trim();

/** Says what differs. Neither version is ever changed or dropped without the user. */
export function conflictMessage(conflict: Conflict): string {
  const { decisionId, text } = conflict;
  switch (conflict.kind) {
    case "settled":
      return `You reworded this open item, and ${decisionId} now settles it with “${text}”, so both are listed until you choose.`;
    case "changed":
      return `You reworded this line, and ${decisionId} has changed since. It now reads “${text}” (${outcomeOf(conflict.line)}).`;
    case "reopened":
      return `You reworded this line, but ${decisionId} no longer supports it, because it was reopened, changed or deleted.`;
    case "duplicate":
      return `This says the same as the line from ${decisionId}. Keep only one of them.`;
  }
}

function outcomeOf({ group }: WorkingItem): string {
  if (group === DECIDED || group === BACKGROUND) return OUTCOMES.required.title;
  if (group === "exclusions") return OUTCOMES.excluded.title;
  return OUTCOMES[group as Outcome].title;
}
