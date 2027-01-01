import type { AnalysisResponse, ClarificationQuestion } from "../contracts/generated";
import { FACT_CATEGORIES, type Requirement } from "./requirements";
import { isBlank } from "./text";

/**
 * The user's own record of what the client answered and what was decided.
 * It sits beside the analysis: nothing here can change a record, its status or its evidence.
 */

export type Outcome = "required" | "optional" | "conditional" | "excluded" | "unresolved";

export const OUTCOMES: Record<Outcome, { title: string; hint: string }> = {
  required: { title: "Required", hint: "The client wants it, with no conditions." },
  optional: { title: "Optional", hint: "Nice to have, not a commitment." },
  conditional: { title: "Conditional", hint: "Only if a stated condition is met." },
  excluded: { title: "Excluded", hint: "Must not be part of the project." },
  unresolved: { title: "Still open", hint: "The answer does not settle it yet." },
};

export interface Reply {
  id: string;
  topicId: string;
  /** What the user says the client wrote. Nobody has checked it. */
  text: string;
  /** Written by us for the saved example. No client ever said it, even if the user edits it. */
  sample: boolean;
}

/** A reply as it read when a decision was recorded, so later changes to it can be noticed. */
export interface Basis {
  replyId: string;
  text: string;
  sample: boolean;
}

export interface Decision {
  id: string;
  requirementIds: string[];
  outcome: Outcome;
  /** The user's reading, kept apart from the client's words. */
  text: string;
  /** Set if and only if the outcome is conditional. */
  condition: string;
  basis: Basis[];
  /** The outcome it had before it was reopened. */
  reopenedFrom: Outcome | null;
}

export type HistoryAction = "recorded" | "changed" | "reopened" | "deleted";

/** One step in the life of a decision, with its content as it was after that step. */
export interface HistoryEntry {
  action: HistoryAction;
  decisionId: string;
  requirementIds: string[];
  outcome: Outcome;
  text: string;
  condition: string;
  replyIds: string[];
}

/** An unfinished form. It is kept here so that switching tabs does not lose it. */
export interface Draft {
  /** The decision being edited, or null for a new one. */
  decisionId: string | null;
  requirementIds: string[];
  outcome: Outcome | null;
  text: string;
  condition: string;
  replyIds: string[];
}

export interface DecisionState {
  replies: Reply[];
  decisions: Decision[];
  drafts: Record<string, Draft>;
  /** Every step in order. Nothing is ever taken out, not even for deleted decisions. */
  history: HistoryEntry[];
  /** The user's wording of each question, by topic. The generated question is never changed. */
  wording: Record<string, string>;
  /** IDs are never used twice, so an old export cannot point at the wrong entry. */
  nextReply: number;
  nextDecision: number;
}

export const NO_DECISIONS: DecisionState = {
  replies: [],
  decisions: [],
  drafts: {},
  history: [],
  wording: {},
  nextReply: 1,
  nextDecision: 1,
};

/** Open requirements to settle together: those that share a question, or a single one. */
export interface Topic {
  id: string;
  question: ClarificationQuestion | null;
  requirements: Requirement[];
}

export const isOpen = (record: Requirement) => record.status !== "confirmed";

/** Covers every open record, because the backend can return fewer questions than open records. */
export function topicsOf(result: AnalysisResponse): Topic[] {
  const open = result.requirements.filter(isOpen);
  const asked = result.questions.map((question) => ({
    id: question.id,
    question,
    requirements: open.filter((r) => question.requirement_ids.includes(r.id)),
  }));
  const covered = new Set(asked.flatMap((topic) => topic.requirements.map((r) => r.id)));
  const alone = open
    .filter((r) => !covered.has(r.id))
    .map((r) => ({ id: r.id, question: null, requirements: [r] }));
  return [...asked, ...alone];
}

export const isSettled = (decision: Decision) => decision.outcome !== "unresolved";

/** The IDs of open records that the user recorded an outcome for. */
export function settledIds(decisions: readonly Decision[]): Set<string> {
  return new Set(decisions.filter(isSettled).flatMap((d) => d.requirementIds));
}

export function decisionFor(decisions: readonly Decision[], id: string): Decision | undefined {
  return decisions.find((d) => d.requirementIds.includes(id));
}

/** Records of a topic that no other decision covers yet. One record has at most one decision. */
export function availableIds(topic: Topic, decisions: readonly Decision[], editing: string | null) {
  const editedIds = decisions.find((d) => d.id === editing)?.requirementIds ?? [];
  const taken = new Set(
    decisions.filter((d) => d.id !== editing).flatMap((d) => d.requirementIds),
  );
  return [...new Set([...topic.requirements.map((r) => r.id), ...editedIds])].filter(
    (id) => !taken.has(id),
  );
}

export function newDraft(topic: Topic, state: DecisionState): Draft {
  return {
    decisionId: null,
    requirementIds: availableIds(topic, state.decisions, null),
    outcome: null,
    text: "",
    condition: "",
    replyIds: repliesTo(topic.id, state.replies).map((r) => r.id),
  };
}

/** An open entry also gets the replies that came after it, because they may be what settles it. */
export function draftOf(decision: Decision, topicId: string, replies: readonly Reply[]): Draft {
  const basis = decision.basis.map((b) => b.replyId);
  const newer = isSettled(decision) ? [] : repliesTo(topicId, replies).map((r) => r.id);
  return {
    decisionId: decision.id,
    requirementIds: decision.requirementIds,
    // A reopened decision needs a new choice.
    outcome: decision.reopenedFrom ? null : decision.outcome,
    text: decision.text,
    condition: decision.condition,
    replyIds: [...new Set([...basis, ...newer])],
  };
}

export const repliesTo = (topicId: string, replies: readonly Reply[]) =>
  replies.filter((r) => r.topicId === topicId && !isBlank(r.text));

export type DraftField = "requirementIds" | "outcome" | "text" | "condition";

export function draftErrors(draft: Draft): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {};
  if (!draft.requirementIds.length) errors.requirementIds = "Choose at least one item.";
  if (!draft.outcome) errors.outcome = "Choose an outcome.";
  if (draft.outcome && draft.outcome !== "unresolved" && isBlank(draft.text)) {
    errors.text = "Write what was decided.";
  }
  if (draft.outcome === "conditional" && isBlank(draft.condition)) {
    errors.condition = "Write the condition. Without one, choose another outcome.";
  }
  return errors;
}

export type DecisionAction =
  | { type: "add-reply"; topicId: string; sample?: string }
  | { type: "edit-reply"; id: string; text: string }
  | { type: "remove-reply"; id: string }
  | { type: "draft"; topicId: string; draft: Draft | null }
  | { type: "record"; topicId: string }
  | { type: "reopen"; id: string }
  | { type: "delete"; id: string }
  | { type: "word"; topicId: string; text: string | null };

export function decisionReducer(state: DecisionState, action: DecisionAction): DecisionState {
  switch (action.type) {
    case "add-reply": {
      const reply = {
        id: number("REPLY", state.nextReply),
        topicId: action.topicId,
        text: action.sample ?? "",
        sample: action.sample !== undefined,
      };
      return { ...state, replies: [...state.replies, reply], nextReply: state.nextReply + 1 };
    }
    case "edit-reply":
      return {
        ...state,
        replies: state.replies.map((r) => (r.id === action.id ? { ...r, text: action.text } : r)),
      };
    case "remove-reply":
      // A decision must never point at a reply that is gone.
      if (usedBy(action.id, state.decisions).length) return state;
      return {
        ...state,
        replies: state.replies.filter((r) => r.id !== action.id),
        drafts: Object.fromEntries(
          Object.entries(state.drafts).map(([topicId, draft]) => [
            topicId,
            { ...draft, replyIds: draft.replyIds.filter((id) => id !== action.id) },
          ]),
        ),
      };
    case "draft":
      return { ...state, drafts: withEntry(state.drafts, action.topicId, action.draft) };
    case "word":
      return { ...state, wording: withEntry(state.wording, action.topicId, action.text) };
    case "record":
      return record(state, action.topicId);
    case "reopen": {
      const decision = state.decisions.find((d) => d.id === action.id);
      if (!decision || !isSettled(decision)) return state;
      const reopened: Decision = {
        ...decision,
        outcome: "unresolved",
        reopenedFrom: decision.outcome,
      };
      return {
        ...state,
        decisions: state.decisions.map((d) => (d.id === action.id ? reopened : d)),
        history: [...state.history, entry("reopened", reopened)],
      };
    }
    case "delete": {
      const decision = state.decisions.find((d) => d.id === action.id);
      if (!decision) return state;
      return {
        ...state,
        history: [...state.history, entry("deleted", decision)],
        decisions: state.decisions.filter((d) => d.id !== action.id),
        drafts: Object.fromEntries(
          Object.entries(state.drafts).filter(([, draft]) => draft.decisionId !== action.id),
        ),
      };
    }
  }
}

const entry = (action: HistoryAction, decision: Decision): HistoryEntry => ({
  action,
  decisionId: decision.id,
  requirementIds: decision.requirementIds,
  outcome: decision.outcome,
  text: decision.text,
  condition: decision.condition,
  replyIds: decision.basis.map((b) => b.replyId),
});

function record(state: DecisionState, topicId: string): DecisionState {
  const draft = state.drafts[topicId];
  if (!draft?.outcome || Object.keys(draftErrors(draft)).length) return state;
  const taken = new Set(
    state.decisions.filter((d) => d.id !== draft.decisionId).flatMap((d) => d.requirementIds),
  );
  const requirementIds = draft.requirementIds.filter((id) => !taken.has(id));
  if (!requirementIds.length) return state;
  const decision: Decision = {
    id: draft.decisionId ?? number("DEC", state.nextDecision),
    requirementIds,
    outcome: draft.outcome,
    text: draft.text.trim(),
    condition: draft.outcome === "conditional" ? draft.condition.trim() : "",
    basis: state.replies
      .filter((r) => draft.replyIds.includes(r.id) && !isBlank(r.text))
      .map((r) => ({ replyId: r.id, text: r.text, sample: r.sample })),
    reopenedFrom: null,
  };
  const known = state.decisions.some((d) => d.id === decision.id);
  return {
    ...state,
    decisions: known
      ? state.decisions.map((d) => (d.id === decision.id ? decision : d))
      : [...state.decisions, decision],
    drafts: withEntry(state.drafts, topicId, null),
    history: [...state.history, entry(known ? "changed" : "recorded", decision)],
    nextDecision: state.nextDecision + (draft.decisionId ? 0 : 1),
  };
}

const number = (prefix: string, n: number) => `${prefix}-${String(n).padStart(3, "0")}`;

function withEntry<T>(entries: Record<string, T>, key: string, value: T | null): Record<string, T> {
  const { [key]: _, ...rest } = entries;
  return value === null ? rest : { ...rest, [key]: value };
}

export const usedBy = (replyId: string, decisions: readonly Decision[]) =>
  decisions.filter((d) => d.basis.some((b) => b.replyId === replyId)).map((d) => d.id);

/** Replies that no longer read as they did when the decision was recorded. */
export function changedReplies(decision: Decision, replies: readonly Reply[]): string[] {
  return decision.basis
    .filter((b) => replies.find((r) => r.id === b.replyId)?.text !== b.text)
    .map((b) => b.replyId);
}

/** Warnings about the decisions themselves. They hold whether or not the decisions are listed. */
export function decisionWarnings({ decisions, replies }: DecisionState): string[] {
  const samples = decisions.filter((d) => d.basis.some((b) => b.sample)).map((d) => d.id);
  const changed = [...new Set(decisions.flatMap((d) => changedReplies(d, replies)))];
  return [
    ...(samples.length
      ? [`Based on made-up sample replies, not on anything a client wrote: ${samples.join(", ")}.`]
      : []),
    ...(changed.length
      ? [`Check before sending: changed after a decision was recorded on it: ${changed.join(", ")}.`]
      : []),
  ];
}

/** Whose word it is. It never claims that anything was checked. */
export function decisionOrigin(decision: Decision, by = "you"): string {
  const ids = decision.basis.map((b) => b.replyId);
  if (!ids.length) return `Recorded by ${by} without a client reply, not verified`;
  const samples = decision.basis.filter((b) => b.sample).length;
  const [one, many] =
    samples === 0
      ? ["the client’s reply", "the client’s replies"]
      : samples === ids.length
        ? ["a made-up sample reply", "made-up sample replies"]
        : ["", "client replies and made-up sample replies"];
  const source = ids.length === 1 ? one : many;
  return `Recorded by ${by} from ${source} (${ids.join(", ")}), not verified`;
}

export const replyTitle = ({ id, sample }: { id: string; sample: boolean }) =>
  sample ? `Made-up sample reply ${id}` : `Client’s reply ${id}`;

/** The line a decision adds to the brief and checklist. */
export function decisionLine({ text, condition }: Pick<Decision, "text" | "condition">): string {
  // A conditional item must never read as unconditional.
  if (!condition || text.toLowerCase().includes(condition.toLowerCase())) return text;
  return `${text} (Condition: ${condition})`;
}

/** Whether every record behind a decision is a fact, such as a deadline, and not work to do. */
export function isFact(decision: Decision, records: readonly Requirement[]): boolean {
  return decision.requirementIds.every((id) => {
    const category = records.find((r) => r.id === id)?.category;
    return category !== undefined && FACT_CATEGORIES.includes(category);
  });
}

export interface OpenQuestion {
  topic: Topic;
  /** The text to send: the user's wording, or else the generated question. */
  text: string;
  origin: "edited" | "added" | null;
}

export function questionOf(topic: Topic, wording: DecisionState["wording"]): OpenQuestion {
  const original = topic.question?.question ?? "";
  const text = wording[topic.id] ?? original;
  const origin = text === original ? null : topic.question ? "edited" : "added";
  return { topic, text, origin };
}

/** Questions that still wait for a decision and have text to send. */
export function openQuestions(topics: readonly Topic[], state: DecisionState): OpenQuestion[] {
  const settled = settledIds(state.decisions);
  return topics
    .filter((topic) => topic.requirements.some((r) => !settled.has(r.id)))
    .map((topic) => questionOf(topic, state.wording))
    .filter((question) => !isBlank(question.text));
}

/** How far a question is. A state never says that the client agreed. */
export const TOPIC_STATES = {
  unanswered: "No answer recorded",
  answered: "Answer noted, still open",
  incomplete: "Incomplete answer, still open",
  reopened: "Reopened, needs a new decision",
  partly: "Partly decided, still open",
  conditional: "Decided by you, with a condition",
  decided: "Decision recorded by you",
} as const;

export type TopicState = keyof typeof TOPIC_STATES;

export function topicState(topic: Topic, state: DecisionState): TopicState {
  const decisions = topic.requirements.map((r) => decisionFor(state.decisions, r.id));
  const settled = decisions.filter((d) => d && isSettled(d));
  if (settled.length === topic.requirements.length) {
    return settled.some((d) => d!.outcome === "conditional") ? "conditional" : "decided";
  }
  if (decisions.some((d) => d?.reopenedFrom)) return "reopened";
  if (settled.length) return "partly";
  if (decisions.some(Boolean)) return "incomplete";
  return repliesTo(topic.id, state.replies).length ? "answered" : "unanswered";
}

export function hasRecords(state: DecisionState): boolean {
  return state.decisions.length > 0 || state.replies.some((r) => !isBlank(r.text));
}
