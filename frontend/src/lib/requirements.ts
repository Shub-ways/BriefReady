import type { AnalysisResponse, Category, Priority } from "../contracts/generated";
import { isBlank } from "./text";

export type Requirement = AnalysisResponse["requirements"][number];
export type Status = Requirement["status"];

export const STATUS_LABELS: Record<Status, string> = {
  confirmed: "Confirmed",
  unclear: "Unclear",
  missing: "Missing",
};

/** Confirmed records in these categories describe the project; they are not work to deliver. */
export const FACT_CATEGORIES: Category[] = ["objective", "context", "timeline", "budget"];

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

export type Filter = Status | "all";
export type ReviewFilter = "all" | "open" | "reviewed";
export type GroupBy = "kind" | "category";

/** What the reader chose to see. It hides records, and never changes them. */
export interface View {
  status: Filter;
  review: ReviewFilter;
  groupBy: GroupBy;
}

export const DEFAULT_VIEW: View = { status: "all", review: "all", groupBy: "kind" };

export interface RecordGroup {
  id: string;
  title: string;
  hint: string | null;
  records: Requirement[];
}

export function visibleGroups(
  requirements: readonly Requirement[],
  view: View,
  reviewed: ReadonlySet<string>,
): RecordGroup[] {
  const records = requirements.filter(
    (r) =>
      (view.status === "all" || r.status === view.status) &&
      (view.review === "all" || reviewed.has(r.id) === (view.review === "reviewed")),
  );
  const groups: RecordGroup[] =
    view.groupBy === "kind"
      ? GROUPS.map((group) => ({ ...group, records: records.filter((r) => groupOf(r) === group.id) }))
      : [...new Set(records.map((r) => r.category))].map((category) => ({
          id: `category-${category}`,
          title: category[0]!.toUpperCase() + category.slice(1),
          hint: null,
          records: records.filter((r) => r.category === category),
        }));
  return groups.filter((group) => group.records.length > 0);
}

/** The longest title a user can type. */
export const MAX_TITLE = 200;

export interface ProjectTitle {
  text: string;
  /** Where the title comes from, because it is never written by this app. */
  source: string;
  isQuote: boolean;
  /** Typed by the user. */
  isOwn?: boolean;
}

/** Reuses text that already exists: a confirmed claim, or else the client's opening words. */
export function projectTitle(result: AnalysisResponse): ProjectTitle {
  const confirmed = result.requirements.filter((r) => r.status === "confirmed");
  const goal = confirmed.find((r) => r.category === "objective" && r.modality === "required");
  if (goal) return { text: goal.claim, source: `Confirmed goal, ${goal.id}`, isQuote: false };
  const first = confirmed.find((r) => groupOf(r) === "required");
  if (first) {
    return { text: first.claim, source: `First confirmed requirement, ${first.id}`, isQuote: false };
  }
  const line = result.original_text.split("\n").find((l) => !isBlank(l)) ?? "";
  return { text: shorten(line.trim(), 90), source: "Opening words of the request", isQuote: true };
}

/** The user's own title, or the generated one if they left it empty. */
export function titleOf(result: AnalysisResponse, own: string | null): ProjectTitle {
  if (own === null || isBlank(own)) return projectTitle(result);
  return { text: own.trim(), source: "Title written by you", isQuote: false, isOwn: true };
}

function shorten(text: string, limit: number): string {
  const points = [...text];
  if (points.length <= limit) return text;
  return `${points.slice(0, limit).join("").replace(/\s+\S*$/, "")}…`;
}
