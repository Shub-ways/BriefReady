import type { AnalysisResponse, ProjectBrief } from "../contracts/generated";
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
}

export type WorkingAction =
  | { type: "edit"; key: string; text: string }
  | { type: "toggle"; key: string }
  | { type: "remove"; key: string }
  | { type: "add"; key: string; group: string }
  | { type: "reset"; items: WorkingItem[] };

export function workingCopyReducer(items: WorkingItem[], action: WorkingAction): WorkingItem[] {
  switch (action.type) {
    case "edit":
      return items.map((i) => (i.key === action.key ? { ...i, text: action.text } : i));
    case "toggle":
      return items.map((i) => (i.key === action.key ? { ...i, done: !i.done } : i));
    case "remove":
      return items.filter((i) => i.key !== action.key);
    case "add": {
      const { key, group } = action;
      return [...items, { key, group, text: "", original: null, requirementIds: [], done: false }];
    }
    case "reset":
      return action.items;
  }
}

/** Who wrote the current text. User text has not been checked against the request. */
export function provenance(item: WorkingItem): "added" | "edited" | null {
  if (item.original === null) return "added";
  return item.text === item.original ? null : "edited";
}

export function isChanged(items: WorkingItem[], generated: WorkingItem[]): boolean {
  return (
    items.length !== generated.length ||
    items.some((item) => item.done || provenance(item) !== null)
  );
}

const BACKGROUND = "background";

export const BRIEF_SECTIONS = [
  { id: "objective", title: "Objective" },
  { id: "confirmed_requirements", title: "Confirmed requirements" },
  { id: BACKGROUND, title: "Background and limits" },
  { id: "exclusions", title: "Exclusions (not part of the project)" },
  { id: "conditional", title: "Conditional" },
  { id: "optional", title: "Optional" },
  { id: "open_decisions", title: "Open decisions" },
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
