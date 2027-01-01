import type {
  AnalysisResponse,
  ClarificationQuestion,
  Evidence,
  ProjectBrief,
} from "../contracts/generated";
import { toUtf16Range } from "../contracts/offsets";
import {
  type Basis,
  type Decision,
  type DecisionState,
  type Draft,
  type HistoryEntry,
  isOpen,
  type Outcome,
  OUTCOMES,
  type Reply,
  topicsOf,
} from "./decisions";
import { EXAMPLE, SAMPLE_REPLIES } from "./example";
import type { Origin } from "./origin";
import { FACT_CATEGORIES, MAX_TITLE, type Requirement } from "./requirements";
import { countCodePoints, isBlank, MAX_CODE_POINTS } from "./text";
import {
  BRIEF_SECTIONS,
  briefItems,
  CHECKLIST_GROUPS,
  checklistItems,
  DECIDED,
  decidedBriefLines,
  decidedChecklistLines,
  type WorkingItem,
} from "./workingCopy";

/**
 * Project files: everything on screen as one JSON file that the user saves and opens.
 * docs/PROJECT_FILE.md describes the format.
 *
 * An opened file is untrusted. parseProject() copies known fields into new objects, one by one,
 * and rejects everything else, so nothing from the file reaches the app unchecked.
 */

export const PROJECT_FORMAT = "briefready-project";
export const PROJECT_VERSION = 1;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const FILE_WARNING =
  "This file contains the client's original request, and every reply, decision and edit you " +
  "recorded, as plain text. Anyone who has the file can read them.";

/** The user's own work on an analysis. */
export interface ProjectWork {
  /** The user's own project title, or null for the generated one. */
  title: string | null;
  reviewed: string[];
  record: DecisionState;
  brief: WorkingItem[];
  checklist: WorkingItem[];
}

export interface Project {
  result: AnalysisResponse;
  origin: Origin;
  work: ProjectWork;
}

/** Its message is shown to the user, so it never repeats anything from the file. */
export class ProjectError extends Error {}

// --- Saving -----------------------------------------------------------------

const ORIGIN_NAMES = {
  live: "live-analysis",
  example: "saved-example",
  file: "project-file",
} as const;

export function projectText(project: Project, savedAt: string): string {
  const { result, origin, work } = project;
  const { drafts, wording, ...record } = work.record;
  const file = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    saved_at: savedAt,
    warning: FILE_WARNING,
    // Only a note for people who read the file. Opening it never relies on this.
    origin: origin.isExample ? ORIGIN_NAMES.example : ORIGIN_NAMES[origin.source],
    analysis: result,
    work: {
      title: work.title,
      reviewed: work.reviewed,
      // Lists, so that nothing in a file is ever used as the name of a property.
      questions: Object.entries(wording).map(([topicId, text]) => ({ topicId, text })),
      ...record,
      drafts: Object.entries(drafts).map(([topicId, draft]) => ({ topicId, ...draft })),
      brief: work.brief,
      checklist: work.checklist,
    },
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Returns null instead of a file that this app could not open again. */
export function checkedProjectText(project: Project, savedAt: string): string | null {
  const text = projectText(project, savedAt);
  try {
    parseProject(text);
    return text;
  } catch {
    return null;
  }
}

// --- Reading ----------------------------------------------------------------

export async function readProject(file: File): Promise<Project> {
  if (file.size > MAX_FILE_BYTES) throw tooLarge();
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new ProjectError("The file could not be read.");
  }
  return parseProject(text);
}

const tooLarge = () => new ProjectError("The file is larger than 2 MB, the limit for project files.");

export function parseProject(text: string): Project {
  if (new Blob([text]).size > MAX_FILE_BYTES) throw tooLarge();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProjectError("The file is not valid JSON, so it is damaged or not a project file.");
  }
  const { format, version } = (isObject(data) ? data : {}) as Record<string, unknown>;
  if (format !== PROJECT_FORMAT) throw new ProjectError("This is not a BriefReady project file.");
  if (version !== PROJECT_VERSION) {
    throw new ProjectError(
      `This file uses a version of the format that is not supported. This app reads version ${PROJECT_VERSION}.`,
    );
  }
  const root = fields(data, "file", [
    "format", "version", "saved_at", "warning", "origin", "analysis", "work",
  ]);
  string(root.saved_at, "saved_at", 40);
  string(root.warning, "warning", 1000);
  const claimed = oneOf(root.origin, "origin", Object.values(ORIGIN_NAMES));
  const result = analysisOf(root.analysis);
  // The content decides, because anyone can write any origin into a file.
  const isExample = JSON.stringify(result) === exampleText();
  return {
    result,
    origin: {
      source: "file",
      isExample,
      isFalseExample: claimed === ORIGIN_NAMES.example && !isExample,
    },
    work: workOf(root.work, result, isExample),
  };
}

let exampleCopy = "";
/** The app's own copy, put through the same reader so that the two texts are comparable. */
const exampleText = () => (exampleCopy ||= JSON.stringify(analysisOf(EXAMPLE)));

// Building blocks. Each one checks a value and returns a clean copy of it.

type Fields<K extends string> = Record<K, unknown>;

function damaged(where: string, problem: string): ProjectError {
  return new ProjectError(`The file is damaged or was changed: ${where} ${problem}.`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Unknown names are refused, which also stops "__proto__" and "constructor". */
function fields<K extends string>(
  value: unknown,
  where: string,
  names: readonly K[],
  optional: readonly string[] = [],
): Fields<K> {
  if (!isObject(value)) throw damaged(where, "is not an object");
  const found = Object.keys(value);
  if (names.some((name) => !Object.hasOwn(value, name))) throw damaged(where, "lacks a field");
  if (found.some((name) => !(names as readonly string[]).includes(name) && !optional.includes(name))) {
    throw damaged(where, "has an unknown field");
  }
  return value as Fields<K>;
}

function list<T>(
  value: unknown,
  where: string,
  max: number,
  read: (entry: unknown, where: string) => T,
): T[] {
  if (!Array.isArray(value)) throw damaged(where, "is not a list");
  if (value.length > max) throw damaged(where, "has too many entries");
  return value.map((entry, index) => read(entry, `${where}[${index}]`));
}

function string(value: unknown, where: string, max = MAX_CODE_POINTS): string {
  if (typeof value !== "string") throw damaged(where, "is not text");
  if (countCodePoints(value) > max) throw damaged(where, "is too long");
  return value;
}

/** Like the backend's own rule for text: visible, and valid Unicode. */
function visible(value: unknown, where: string, max: number): string {
  const text = string(value, where, max);
  if (isBlank(text)) throw damaged(where, "is empty");
  if (/\p{Surrogate}/u.test(text)) throw damaged(where, "is not valid Unicode");
  return text;
}

function boolean(value: unknown, where: string): boolean {
  if (typeof value !== "boolean") throw damaged(where, "is not true or false");
  return value;
}

function integer(value: unknown, where: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw damaged(where, "is not a valid number");
  }
  return value as number;
}

function oneOf<T extends string>(value: unknown, where: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw damaged(where, "has an unknown value");
  return value as T;
}

function matching(value: unknown, where: string, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) throw damaged(where, "is not a valid ID");
  return value;
}

function unique<T>(values: T[], where: string, key: (value: T) => string): T[] {
  if (new Set(values.map(key)).size !== values.length) throw damaged(where, "repeats an entry");
  return values;
}

/** A list of IDs that must all exist. */
function references(
  value: unknown,
  where: string,
  known: ReadonlySet<string>,
  { allowEmpty = false } = {},
): string[] {
  const ids = list(value, where, 200, (id, at) => {
    if (typeof id !== "string" || !known.has(id)) throw damaged(at, "points to something unknown");
    return id;
  });
  if (!ids.length && !allowEmpty) throw damaged(where, "is empty");
  return unique(ids, where, String);
}

// The analysis: the rules of backend/app/contracts.py, and the limits of ai_schemas.py.

const CATEGORIES = [
  "objective", "context", "functional", "design", "content", "technical", "timeline", "budget",
  "legal", "support", "other",
] as const;
const MODALITIES = ["required", "excluded", "conditional", "optional"] as const;
const STAGES = ["extraction", "review", "validation"] as const;
const ISSUE_CODES = [
  "stage_failed", "candidate_rejected", "claim_rejected", "not_reviewed", "output_truncated",
  "evidence_rejected", "reference_rejected",
] as const;
const MAX_AI_TEXT = 600;

function analysisOf(value: unknown): AnalysisResponse {
  const at = "analysis";
  const raw = fields(value, at, [
    "original_text", "state", "issues", "requirements", "questions", "brief", "checklist",
  ]);
  const text = visible(raw.original_text, `${at}.original_text`, MAX_CODE_POINTS);
  const state = oneOf(raw.state, `${at}.state`, ["complete", "partial"]);
  const issues = list(raw.issues, `${at}.issues`, 20, (entry, where) => {
    const issue = fields(entry, where, ["stage", "code", "message"]);
    return {
      stage: oneOf(issue.stage, `${where}.stage`, STAGES),
      code: oneOf(issue.code, `${where}.code`, ISSUE_CODES),
      message: visible(issue.message, `${where}.message`, 1000),
    };
  });
  const requirements = unique(
    list(raw.requirements, `${at}.requirements`, 60, (entry, where) => recordOf(entry, where, text)),
    `${at}.requirements`,
    (r) => r.id,
  );
  if (!requirements.length) throw damaged(`${at}.requirements`, "is empty");
  const open = new Set(requirements.filter(isOpen).map((r) => r.id));
  const questions = unique(
    list(raw.questions, `${at}.questions`, 8, (entry, where): ClarificationQuestion => {
      const question = fields(entry, where, ["id", "priority", "question", "requirement_ids"]);
      return {
        id: matching(question.id, `${where}.id`, /^Q-[0-9]{3}$/),
        priority: oneOf(question.priority, `${where}.priority`, ["P1", "P2", "P3"]),
        question: visible(question.question, `${where}.question`, MAX_AI_TEXT),
        requirement_ids: nonEmpty(
          references(question.requirement_ids, `${where}.requirement_ids`, open),
        ),
      };
    }),
    `${at}.questions`,
    (q) => q.id,
  );
  const brief = raw.brief === null ? null : generatedBriefOf(raw.brief, requirements);
  const checklist = raw.checklist === null ? null : generatedChecklistOf(raw.checklist, requirements);
  if ((state === "complete") !== (issues.length === 0)) throw damaged(at, "contradicts its own state");
  if (state === "complete" && (!brief || !checklist)) throw damaged(at, "lacks a brief or checklist");
  return {
    original_text: text,
    state,
    issues,
    requirements: nonEmpty(requirements),
    questions,
    brief,
    checklist,
  };
}

const nonEmpty = <T>(values: T[]) => values as [T, ...T[]];

function recordOf(value: unknown, where: string, text: string): Requirement {
  const status = oneOf((isObject(value) ? value : {}).status, `${where}.status`, [
    "confirmed", "unclear", "missing",
  ]);
  const common = ["id", "category", "claim", "reason", "status", "modality"] as const;
  const raw = fields(
    value,
    where,
    status === "missing" ? common : ([...common, "evidence", "condition"] as const),
  ) as Fields<(typeof common)[number] | "evidence" | "condition">;
  const base = {
    id: matching(raw.id, `${where}.id`, /^REQ-[0-9]{3}$/),
    category: oneOf(raw.category, `${where}.category`, CATEGORIES),
    claim: visible(raw.claim, `${where}.claim`, MAX_AI_TEXT),
    reason: visible(raw.reason, `${where}.reason`, MAX_AI_TEXT),
  };
  if (status === "missing") {
    return { ...base, status, modality: oneOf(raw.modality, `${where}.modality`, ["undetermined"]) };
  }
  const evidence = list(raw.evidence, `${where}.evidence`, 5, (entry, at) => quoteOf(entry, at, text));
  if (!evidence.length) throw damaged(`${where}.evidence`, "is empty");
  unique(evidence, `${where}.evidence`, (e) => `${e.start}-${e.end}`);
  const condition =
    raw.condition === null ? null : visible(raw.condition, `${where}.condition`, MAX_AI_TEXT);
  const rest = { evidence: nonEmpty(evidence), condition };
  const record: Requirement =
    status === "confirmed"
      ? { ...base, ...rest, status, modality: oneOf(raw.modality, `${where}.modality`, MODALITIES) }
      : {
          ...base,
          ...rest,
          status,
          modality: oneOf(raw.modality, `${where}.modality`, [...MODALITIES, "undetermined"]),
        };
  if ((record.modality === "conditional") !== (condition !== null)) {
    throw damaged(where, "has a condition that does not fit its kind");
  }
  return record;
}

/** Looks the quote up again in the request text of the same file. */
function quoteOf(value: unknown, where: string, text: string): Evidence {
  const raw = fields(value, where, ["quote", "start", "end"]);
  const evidence = {
    quote: visible(raw.quote, `${where}.quote`, MAX_CODE_POINTS),
    start: integer(raw.start, `${where}.start`, 0, MAX_CODE_POINTS),
    end: integer(raw.end, `${where}.end`, 1, MAX_CODE_POINTS),
  };
  let found: string | null = null;
  try {
    const range = toUtf16Range(text, evidence);
    found = text.slice(range.start, range.end);
  } catch {
    // The offsets do not fit the text, which is reported below.
  }
  if (found !== evidence.quote) throw damaged(where, "does not match the request text");
  return evidence;
}

function sectionOf(record: Requirement): keyof ProjectBrief {
  if (record.status !== "confirmed") return "open_decisions";
  if (record.modality === "excluded") return "exclusions";
  if (record.modality !== "required") return record.modality;
  return record.category === "objective" ? "objective" : "confirmed_requirements";
}

/** The texts the backend could have written for a record. Anything else was changed later. */
function generatedTexts(record: Requirement): string[] {
  if (record.status === "missing") return [`Not decided: ${record.claim}`];
  if (record.status === "unclear") return [`Unclear: ${record.claim}`];
  // Python and JavaScript compare letter case differently, so both forms are accepted.
  return record.condition
    ? [record.claim, `${record.claim} (Condition: ${record.condition})`]
    : [record.claim];
}

function generatedLine(raw: Fields<"text" | "requirement_ids">, where: string, records: Requirement[]) {
  const [id] = references(raw.requirement_ids, where, new Set(records.map((r) => r.id)));
  const record = records.find((r) => r.id === id)!;
  if ((raw.requirement_ids as unknown[]).length !== 1 || !generatedTexts(record).includes(raw.text as string)) {
    throw damaged(where, "does not match its requirement");
  }
  return { record, text: raw.text as string, requirement_ids: nonEmpty([record.id]) };
}

function generatedBriefOf(value: unknown, records: Requirement[]): ProjectBrief {
  const names = [
    "objective", "confirmed_requirements", "exclusions", "conditional", "optional", "open_decisions",
  ] as const;
  const raw = fields(value, "analysis.brief", names);
  const read = (name: (typeof names)[number]) => {
    const where = `analysis.brief.${name}`;
    const lines = list(raw[name], where, 60, (entry, at) => {
      const { record, ...line } = generatedLine(fields(entry, at, ["text", "requirement_ids"]), at, records);
      if (sectionOf(record) !== name) throw damaged(at, "is in the wrong section");
      return line;
    });
    unique(lines, where, (line) => line.requirement_ids[0]);
    if (lines.length !== records.filter((r) => sectionOf(r) === name).length) {
      throw damaged(where, "lacks a requirement");
    }
    return lines;
  };
  return {
    objective: read("objective"),
    confirmed_requirements: read("confirmed_requirements"),
    exclusions: read("exclusions"),
    conditional: read("conditional"),
    optional: read("optional"),
    open_decisions: read("open_decisions"),
  };
}

function generatedChecklistOf(value: unknown, records: Requirement[]) {
  const where = "analysis.checklist";
  const deliverable = records.filter(
    (r) =>
      r.status === "confirmed" && r.modality !== "excluded" && !FACT_CATEGORIES.includes(r.category),
  );
  const items = list(fields(value, where, ["items"]).items, `${where}.items`, 60, (entry, at) => {
    const raw = fields(entry, at, ["id", "text", "modality", "requirement_ids"]);
    const { record, ...line } = generatedLine(raw, at, deliverable);
    if (raw.modality !== record.modality) throw damaged(at, "has the wrong kind");
    return {
      id: matching(raw.id, `${at}.id`, /^DEL-[0-9]{3}$/),
      text: line.text,
      modality: oneOf(raw.modality, at, ["required", "conditional", "optional"]),
      requirement_ids: line.requirement_ids,
    };
  });
  unique(items, `${where}.items`, (item) => item.id);
  unique(items, `${where}.items`, (item) => item.requirement_ids[0]);
  if (items.length !== deliverable.length) throw damaged(where, "lacks a requirement");
  return { items };
}

// The user's work

const OUTCOME_NAMES = Object.keys(OUTCOMES) as Outcome[];
const DECISION_ID = /^DEC-[0-9]{3,6}$/;

function workOf(value: unknown, result: AnalysisResponse, isExample: boolean): ProjectWork {
  const raw = fields(value, "work", [
    "reviewed", "questions", "replies", "decisions", "history", "drafts", "nextReply",
    "nextDecision", "brief", "checklist",
  ], ["title"]); // Files saved before titles could be edited have none.
  const records = new Set(result.requirements.map((r) => r.id));
  const open = new Set(result.requirements.filter(isOpen).map((r) => r.id));
  const topics = new Set(topicsOf(result).map((t) => t.id));
  const topicOf = (id: unknown, at: string) => references([id], at, topics)[0]!;

  // A sample reply stays a sample, even if a file says that a client wrote it.
  const isSample = (flag: unknown, text: string, at: string) =>
    boolean(flag, at) || (isExample && Object.values(SAMPLE_REPLIES).includes(text));

  const replies = unique(
    list(raw.replies, "work.replies", 200, (entry, at): Reply => {
      const reply = fields(entry, at, ["id", "topicId", "text", "sample"]);
      const text = string(reply.text, `${at}.text`);
      return {
        id: matching(reply.id, `${at}.id`, /^REPLY-[0-9]{3,6}$/),
        topicId: topicOf(reply.topicId, `${at}.topicId`),
        text,
        sample: isSample(reply.sample, text, `${at}.sample`),
      };
    }),
    "work.replies",
    (r) => r.id,
  );
  const replyIds = new Set(replies.map((r) => r.id));

  const decisions = unique(
    list(raw.decisions, "work.decisions", 60, (entry, at): Decision => {
      const d = fields(entry, at, [
        "id", "requirementIds", "outcome", "text", "condition", "basis", "reopenedFrom",
      ]);
      const outcome = oneOf(d.outcome, `${at}.outcome`, OUTCOME_NAMES);
      const reopenedFrom =
        d.reopenedFrom === null ? null : oneOf(d.reopenedFrom, `${at}.reopenedFrom`, OUTCOME_NAMES);
      const decision: Decision = {
        id: matching(d.id, `${at}.id`, DECISION_ID),
        requirementIds: references(d.requirementIds, `${at}.requirementIds`, open),
        outcome,
        text: string(d.text, `${at}.text`),
        condition: string(d.condition, `${at}.condition`),
        basis: unique(
          list(d.basis, `${at}.basis`, 200, (item, where): Basis => {
            const basis = fields(item, where, ["replyId", "text", "sample"]);
            const [replyId] = references([basis.replyId], where, replyIds);
            const text = string(basis.text, `${where}.text`);
            const isFromSample = replies.find((r) => r.id === replyId)!.sample;
            return {
              replyId: replyId!,
              text,
              sample: isSample(basis.sample, text, where) || isFromSample,
            };
          }),
          `${at}.basis`,
          (b) => b.replyId,
        ),
        reopenedFrom,
      };
      const isReopenedRight =
        reopenedFrom === null || (outcome === "unresolved" && reopenedFrom !== "unresolved");
      const needsCondition = (reopenedFrom ?? outcome) === "conditional";
      const needsText = (reopenedFrom ?? outcome) !== "unresolved";
      if (
        !isReopenedRight ||
        needsCondition === isBlank(decision.condition) ||
        (needsText && isBlank(decision.text))
      ) {
        throw damaged(at, "is not a complete decision");
      }
      return decision;
    }),
    "work.decisions",
    (d) => d.id,
  );
  unique(decisions.flatMap((d) => d.requirementIds), "work.decisions", String);
  const decisionIds = new Set(decisions.map((d) => d.id));

  // History can name replies and decisions that are gone, but only existing requirements.
  const history = list(raw.history, "work.history", 1000, (entry, at): HistoryEntry => {
    const h = fields(entry, at, [
      "action", "decisionId", "requirementIds", "outcome", "text", "condition", "replyIds",
    ]);
    return {
      action: oneOf(h.action, `${at}.action`, ["recorded", "changed", "reopened", "deleted"]),
      decisionId: matching(h.decisionId, `${at}.decisionId`, DECISION_ID),
      requirementIds: references(h.requirementIds, `${at}.requirementIds`, open),
      outcome: oneOf(h.outcome, `${at}.outcome`, OUTCOME_NAMES),
      text: string(h.text, `${at}.text`),
      condition: string(h.condition, `${at}.condition`),
      replyIds: list(h.replyIds, `${at}.replyIds`, 200, (id, where) =>
        matching(id, where, /^REPLY-[0-9]{3,6}$/),
      ),
    };
  });
  for (const { id } of decisions) {
    if (!history.some((h) => h.decisionId === id)) throw damaged("work.history", "lacks a decision");
  }

  const drafts = unique(
    list(raw.drafts, "work.drafts", topics.size, (entry, at) => {
      const d = fields(entry, at, [
        "topicId", "decisionId", "requirementIds", "outcome", "text", "condition", "replyIds",
      ]);
      const draft: Draft = {
        decisionId:
          d.decisionId === null ? null : references([d.decisionId], `${at}.decisionId`, decisionIds)[0]!,
        requirementIds: references(d.requirementIds, `${at}.requirementIds`, open, { allowEmpty: true }),
        outcome: d.outcome === null ? null : oneOf(d.outcome, `${at}.outcome`, OUTCOME_NAMES),
        text: string(d.text, `${at}.text`),
        condition: string(d.condition, `${at}.condition`),
        replyIds: references(d.replyIds, `${at}.replyIds`, replyIds, { allowEmpty: true }),
      };
      const topicId = topicOf(d.topicId, `${at}.topicId`);
      // The form offers only these, so any other item would be decided without being seen.
      const offered = [
        ...topicsOf(result).find((t) => t.id === topicId)!.requirements.map((r) => r.id),
        ...(decisions.find((other) => other.id === draft.decisionId)?.requirementIds ?? []),
      ];
      if (draft.requirementIds.some((id) => !offered.includes(id))) {
        throw damaged(at, "settles an item of another question");
      }
      return { topicId, draft };
    }),
    "work.drafts",
    (d) => d.topicId,
  );
  const questions = unique(
    list(raw.questions, "work.questions", topics.size, (entry, at) => {
      const q = fields(entry, at, ["topicId", "text"]);
      return { topicId: topicOf(q.topicId, `${at}.topicId`), text: string(q.text, `${at}.text`) };
    }),
    "work.questions",
    (q) => q.topicId,
  );

  // A new entry must never get the ID of an earlier one.
  const next = (value: unknown, at: string, ids: string[]) => {
    const highest = Math.max(0, ...ids.map((id) => Number(id.split("-")[1])));
    return integer(value, at, highest + 1, 999_999);
  };
  const known = new Set(history.map((h) => h.decisionId));
  const lines = {
    brief: decidedBriefLines(result, decisions),
    checklist: decidedChecklistLines(result, decisions),
  };
  const { title } = raw as { title?: unknown };
  return {
    title: title === undefined || title === null ? null : string(title, "work.title", MAX_TITLE),
    reviewed: references(raw.reviewed, "work.reviewed", records, { allowEmpty: true }),
    record: {
      replies,
      decisions,
      history,
      drafts: Object.fromEntries(drafts.map((d) => [d.topicId, d.draft])),
      wording: Object.fromEntries(questions.map((q) => [q.topicId, q.text])),
      nextReply: next(raw.nextReply, "work.nextReply", [
        ...replies.map((r) => r.id),
        ...history.flatMap((h) => h.replyIds),
      ]),
      nextDecision: next(raw.nextDecision, "work.nextDecision", history.map((h) => h.decisionId)),
    },
    brief: result.brief
      ? linesOf(raw.brief, "work.brief", briefItems(result), lines.brief, records, {
          known,
          decided: [DECIDED, "background", "exclusions", "conditional", "optional"],
          added: BRIEF_SECTIONS.map((s) => s.id).filter((id) => id !== DECIDED),
          canTick: false,
        })
      : noLines(raw.brief, "work.brief"),
    checklist: result.checklist
      ? linesOf(raw.checklist, "work.checklist", checklistItems(result), lines.checklist, records, {
          known,
          decided: CHECKLIST_GROUPS.map((g) => g.id).filter((id) => id !== "added"),
          added: ["added"],
          canTick: true,
        })
      : noLines(raw.checklist, "work.checklist"),
  };
}

const noLines = (value: unknown, where: string) =>
  list(value, where, 0, (): WorkingItem => {
    throw damaged(where, "should be empty");
  });

interface LineRules {
  /** Every decision there has ever been. A reworded line can outlive its decision. */
  known: ReadonlySet<string>;
  /** The groups for lines from decisions, and for lines the user added. */
  decided: string[];
  added: string[];
  canTick: boolean;
}

/**
 * A line may only look generated if the analysis in the same file generates it. Otherwise a file
 * could show someone's own text as an unedited line from the analysis. A decision's line may be
 * out of date, because shownLines() then marks it.
 */
function linesOf(
  value: unknown,
  where: string,
  generated: WorkingItem[],
  decided: WorkingItem[],
  records: ReadonlySet<string>,
  rules: LineRules,
): WorkingItem[] {
  const items = list(value, where, 500, (entry, at): WorkingItem => {
    const raw = fields(
      entry,
      at,
      ["key", "group", "text", "original", "requirementIds", "done"],
      ["decisionId", "removed", "accepted"],
    ) as Fields<
      | "key" | "group" | "text" | "original" | "requirementIds" | "done"
      | "decisionId" | "removed" | "accepted"
    >;
    const key = string(raw.key, `${at}.key`, 60);
    const base = {
      text: string(raw.text, `${at}.text`),
      done: boolean(raw.done, `${at}.done`),
      ...(raw.accepted === undefined
        ? {}
        : { accepted: string(raw.accepted, `${at}.accepted`, 3 * MAX_CODE_POINTS) }),
    };
    if (base.done && !rules.canTick) throw damaged(at, "cannot be ticked");
    const ids = (allowEmpty: boolean) =>
      references(raw.requirementIds, `${at}.requirementIds`, records, { allowEmpty });

    if (raw.decisionId !== undefined) {
      const decisionId = matching(raw.decisionId, `${at}.decisionId`, DECISION_ID);
      if (key !== decisionId || !rules.known.has(key)) {
        throw damaged(at, "does not match its decision");
      }
      return {
        key,
        group: oneOf(raw.group, `${at}.group`, rules.decided),
        // Twice the limit, because it can join a decision and its condition.
        original: string(raw.original, `${at}.original`, 2 * MAX_CODE_POINTS + 20),
        requirementIds: ids(false),
        decisionId,
        ...base,
        text: string(raw.text, `${at}.text`, 2 * MAX_CODE_POINTS + 20),
        ...(raw.removed === undefined ? {} : { removed: boolean(raw.removed, `${at}.removed`) }),
      };
    }
    if (raw.removed !== undefined) throw damaged(at, "has an unknown field");
    if (raw.original === null) {
      return {
        key: matching(key, `${at}.key`, /^added-[0-9]{1,9}$/),
        group: oneOf(raw.group, `${at}.group`, rules.added),
        original: null,
        requirementIds: ids(true),
        ...base,
      };
    }
    const source = generated.find((g) => g.key === key);
    if (
      !source ||
      source.original !== raw.original ||
      source.group !== raw.group ||
      source.requirementIds.join() !== ids(false).join()
    ) {
      throw damaged(at, "does not match the analysis");
    }
    return { ...source, ...base };
  });
  unique(items, where, (item) => item.key);
  if (decided.some((line) => !items.some((item) => item.key === line.key))) {
    throw damaged(where, "lacks the line of a decision");
  }
  return items;
}
