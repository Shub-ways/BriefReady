import type { AnalysisResponse, Category, Priority } from "../contracts/generated";

export type Requirement = AnalysisResponse["requirements"][number];
export type Status = Requirement["status"];

export const STATUS_LABELS: Record<Status, string> = {
  confirmed: "Confirmed",
  unclear: "Unclear",
  missing: "Missing",
};

/** Confirmed records in these categories describe the project; they are not work to deliver. */
const FACT_CATEGORIES: Category[] = ["objective", "context", "timeline", "budget"];

export const GROUPS = [
  { id: "required", title: "Required", hint: "The client wants these, with no conditions." },
  {
    id: "excluded",
    title: "Excluded",
    hint: "The client confirmed these must not be part of the project.",
  },
  { id: "conditional", title: "Conditional", hint: "These apply only if the condition is met." },
  { id: "optional", title: "Optional", hint: "Nice to have. The client did not commit to these." },
  { id: "facts", title: "Goals, background and limits", hint: "Facts that shape the project." },
  { id: "unclear", title: "Unclear", hint: "Mentioned, but not safe to act on yet." },
  { id: "missing", title: "Missing", hint: "Decisions the client has not mentioned." },
] as const;

export type GroupId = (typeof GROUPS)[number]["id"];

export function groupOf(record: Requirement): GroupId {
  if (record.status !== "confirmed") return record.status;
  if (record.modality !== "required") return record.modality;
  return FACT_CATEGORIES.includes(record.category) ? "facts" : "required";
}

export const MODALITY_LABELS = {
  required: "Required",
  excluded: "Excluded",
  conditional: "Conditional",
  optional: "Optional",
} as const;

export const PRIORITIES: Record<Priority, { title: string; hint: string }> = {
  P1: { title: "Ask first", hint: "The scope or feasibility depends on the answer." },
  P2: { title: "Ask before building", hint: "Affects how the work is done or accepted." },
  P3: { title: "Ask when convenient", hint: "Preferences and refinements." },
};
