import type { AnalysisResponse, Priority } from "../contracts/generated";
import {
  changedReplies,
  type Decision,
  decisionLine,
  decisionOrigin,
  decisionWarnings,
  type DecisionState,
  hasRecords,
  isOpen,
  NO_DECISIONS,
  type HistoryEntry,
  type OpenQuestion,
  openQuestions,
  OUTCOMES,
  repliesTo,
  type Reply,
  replyTitle,
  settledIds,
  topicsOf,
} from "./decisions";
import { LIVE, type Origin, originNote } from "./origin";
import { type ProjectTitle, type Requirement, STATUS_LABELS } from "./requirements";
import {
  BRIEF_SECTIONS,
  briefItems,
  CHECKLIST_GROUPS,
  checklistItems,
  conflictMessage,
  DECIDED,
  decidedBriefLines,
  decidedChecklistLines,
  OPEN,
  provenance,
  type ShownLine,
  shownLines,
  withDecisions,
  type WorkingItem,
} from "./workingCopy";

export const REVIEW_NOTE =
  "Prepared with BriefReady. The AI may have misread or missed requirements, so check this " +
  "against the client's original request before agreeing to it.";
const EDIT_NOTE = "Lines marked *edited* or *added* were written by the user and not verified.";
export const DECISION_NOTE =
  "Client replies and decisions were typed in by the user. BriefReady cannot check who wrote " +
  "them, and a recorded decision does not prove that the client agreed.";
export const NOTHING_OPEN =
  "None left without a recorded outcome. This does not prove that the client agreed or that " +
  "nothing is missing.";

/** A question as the brief lists it. Generated questions already have this shape. */
export interface ListedQuestion {
  priority: Priority | null;
  question: string;
  requirement_ids: readonly string[];
  origin?: OpenQuestion["origin"];
}

/** The questions that still wait for a decision, each with only its open items. */
export function listedQuestions(result: AnalysisResponse, state: DecisionState): ListedQuestion[] {
  const settled = settledIds(state.decisions);
  return openQuestions(topicsOf(result), state).map(({ topic, text, origin }) => ({
    priority: topic.question?.priority ?? null,
    question: text,
    requirement_ids: topic.requirements.map((r) => r.id).filter((id) => !settled.has(id)),
    origin,
  }));
}

export function briefMarkdown(
  items: WorkingItem[],
  questions: readonly ListedQuestion[],
  result: AnalysisResponse,
  state: DecisionState = NO_DECISIONS,
  origin: Origin = LIVE,
  title?: ProjectTitle,
): string {
  const added = decidedBriefLines(result, state.decisions);
  const generated = withDecisions(briefItems(result), added);
  const shown = shownLines(items, added, state.decisions);
  const sections = BRIEF_SECTIONS.flatMap(({ id, title }) => {
    const lines = inGroup(shown, id).map((entry) => `- ${line(entry, state.decisions)}`);
    if (id === DECIDED && !lines.length) return [];
    return [`## ${title}\n\n${lines.join("\n") || emptySection(id, result, state.decisions)}`];
  });
  const asked = questions.map((question, index) => `${index + 1}. ${questionLine(question)}`);
  sections.push(`## Questions for the client\n\n${asked.join("\n") || "None."}`);
  if (hasRecords(state)) sections.push(decisionLog(result, state));
  const removed = removedLines(items, generated, state);
  return assemble("Project brief", sections, shown, removed, result, state, origin, title);
}

export function checklistMarkdown(
  items: WorkingItem[],
  result: AnalysisResponse,
  state: DecisionState = NO_DECISIONS,
  origin: Origin = LIVE,
  title?: ProjectTitle,
): string {
  const added = decidedChecklistLines(result, state.decisions);
  const generated = withDecisions(checklistItems(result), added);
  const shown = shownLines(items, added, state.decisions);
  const sections = CHECKLIST_GROUPS.flatMap(({ id, title }) => {
    const lines = inGroup(shown, id).map(
      (entry) => `- [${entry.item.done ? "x" : " "}] ${line(entry, state.decisions)}`,
    );
    return lines.length ? [`## ${title}\n\n${lines.join("\n")}`] : [];
  });
  const body = sections.length ? sections : ["No items."];
  const removed = removedLines(items, generated, state);
  return assemble("Deliverables checklist", body, shown, removed, result, state, origin, title);
}

/** Every reply, decision and open item, with the AI finding each of them is about. */
export function recordMarkdown(
  result: AnalysisResponse,
  state: DecisionState,
  origin: Origin = LIVE,
): string {
  const steps = state.history.map((entry, index) => `${index + 1}. ${inline(historyLine(entry))}`);
  const sections = [
    decisionLog(result, state),
    openItems(result, state),
    ...(steps.length ? [`## History of decisions\n\n${steps.join("\n")}`] : []),
  ];
  return assemble("Decision record", sections, [], 0, result, state, origin);
}

/** The questions that still wait for a decision, for the user's own follow-up. */
export function openQuestionsMarkdown(
  result: AnalysisResponse,
  state: DecisionState,
  origin: Origin = LIVE,
): string {
  return assemble("Open questions", [openItems(result, state)], [], 0, result, state, origin);
}

/** One step of the history as a sentence, with what the decision said after that step. */
export function historyLine(entry: HistoryEntry): string {
  const { action, decisionId, outcome, requirementIds, replyIds } = entry;
  const text = decisionLine(entry);
  return [
    `${decisionId} ${action}`,
    // A reopened entry is always open. The step before it says what it was.
    action === "reopened" ? "" : `, ${OUTCOMES[outcome].title.toLowerCase()}`,
    ` (${[...requirementIds, ...replyIds].join(", ")})`,
    text ? `: ${text}` : "",
  ].join("");
}

/** What an empty section says. An empty list of open decisions is not an agreement. */
export function emptySection(
  id: string,
  result: AnalysisResponse,
  decisions: readonly Decision[],
): string {
  const settled = settledIds(decisions);
  const isDone = settled.size > 0 && result.requirements.every((r) => !isOpen(r) || settled.has(r.id));
  return id === OPEN && isDone ? NOTHING_OPEN : "None identified.";
}

/** How many generated or decided lines the user took out or emptied. */
export function removedLines(
  items: readonly WorkingItem[],
  generated: readonly WorkingItem[],
  { decisions }: DecisionState,
): number {
  const kept = new Set(
    items.filter((item) => !item.removed && item.text.trim()).map((item) => item.key),
  );
  const settled = settledIds(decisions);
  const isSettledLine = (g: WorkingItem) =>
    g.group === OPEN && g.requirementIds.every((id) => settled.has(id));
  return generated.filter((g) => !kept.has(g.key) && !isSettledLine(g)).length;
}

/** Plain text to send to the client, so it leaves out internal IDs and priorities. */
export function clientMessage(questions: readonly OpenQuestion[], withQuotes: boolean): string {
  return questions
    .map(({ topic, text }, index) => {
      const quotes = withQuotes ? topic.requirements.flatMap(quotesOf) : [];
      const context = quotes.length ? [`   You wrote: ${quotes.join(" / ")}`] : [];
      return [`${index + 1}. ${text.trim()}`, ...context].join("\n");
    })
    .join("\n");
}

const quotesOf = (record: Requirement) =>
  record.status === "missing"
    ? []
    : record.evidence.map((e) => `“${e.quote.trim().replace(/\s+/g, " ")}”`);

export const downloadMarkdown = (filename: string, content: string) =>
  download(filename, content, "text/markdown;charset=utf-8");

export function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function assemble(
  title: string,
  sections: string[],
  shown: ShownLine[],
  removed: number,
  result: AnalysisResponse,
  state: DecisionState,
  origin: Origin,
  project?: ProjectTitle,
): string {
  const label = originNote(origin);
  const notes = [REVIEW_NOTE];
  if (hasRecords(state)) notes.push(DECISION_NOTE, ...decisionWarnings(state));
  if (shown.some(({ item }) => item.text.trim() && provenance(item))) notes.push(EDIT_NOTE);
  if (removed) {
    notes.push(`${removed} generated ${removed === 1 ? "line was" : "lines were"} removed by the user.`);
  }
  const name = project
    ? [`**Project:** ${inline(project.text)}${project.isOwn ? " *(title written by the user)*" : ""}`]
    : [];
  const partial =
    result.state === "partial"
      ? [`**Partial analysis.** ${result.issues.map((issue) => issue.message).join(" ")}`]
      : [];
  return `${[`# ${title}`, ...(label ? [label] : []), ...name, ...partial, ...sections, "---", notes.join(" ")].join("\n\n")}\n`;
}

function inGroup(shown: ShownLine[], group: string): ShownLine[] {
  return shown.filter(({ item }) => item.group === group && item.text.trim());
}

function line({ item, conflict }: ShownLine, decisions: readonly Decision[]): string {
  const origin = provenance(item);
  const decision = decisions.find((d) => d.id === item.decisionId);
  const ids = item.requirementIds.length ? ` (${item.requirementIds.join(", ")})` : "";
  const source = decision ? ` *${decision.id}: ${lowerFirst(decisionOrigin(decision))}*` : "";
  const warning = conflict ? ` **Check this line:** ${inline(conflictMessage(conflict))}` : "";
  return `${inline(item.text)}${ids}${source}${origin ? ` *${origin}*` : ""}${warning}`;
}

const lowerFirst = (text: string) => text[0]!.toLowerCase() + text.slice(1);

function questionLine({ priority, question, requirement_ids, origin }: ListedQuestion): string {
  const label = priority ? `**${priority}** ` : "";
  return `${label}${inline(question)} (${requirement_ids.join(", ")})${origin ? ` *${origin}*` : ""}`;
}

const enteredReply = (reply: Pick<Reply, "id" | "sample">) =>
  reply.sample ? replyTitle(reply) : `${reply.id}, as entered by the user`;

function decisionLog(result: AnalysisResponse, state: DecisionState): string {
  const entries = state.decisions.map((decision) => {
    const { id, outcome, reopenedFrom, basis } = decision;
    const text = inline(decisionLine(decision));
    const about = decision.requirementIds.map((rid) => {
      const record = result.requirements.find((r) => r.id === rid)!;
      return `- About ${rid}. AI finding, unchanged: ${STATUS_LABELS[record.status].toLowerCase()}. ${inline(record.claim)}`;
    });
    const changed = changedReplies(decision, state.replies);
    return [
      `### ${id}: ${OUTCOMES[outcome].title}`,
      ...(reopenedFrom
        ? [`Reopened. It was ${OUTCOMES[reopenedFrom].title.toLowerCase()} before.${text ? ` Earlier wording: ${text}` : ""}`]
        : text ? [text] : []),
      `*${decisionOrigin(decision)}.*`,
      about.join("\n"),
      ...basis.map((b) => `${enteredReply({ id: b.replyId, sample: b.sample })}:\n\n${blockquote(b.text)}`),
      ...(changed.length
        ? [`**Check this decision:** the text of ${changed.join(", ")} was changed after it was recorded.`]
        : []),
    ].join("\n\n");
  });
  const used = new Set(
    state.decisions.flatMap((d) => (changedReplies(d, state.replies).length ? [] : d.basis.map((b) => b.replyId))),
  );
  const others = topicsOf(result).flatMap((topic) =>
    repliesTo(topic.id, state.replies)
      .filter((reply) => !used.has(reply.id))
      .map(
        (reply) =>
          `${enteredReply(reply)}, about ${topic.requirements.map((r) => r.id).join(", ")}:\n\n${blockquote(reply.text)}`,
      ),
  );
  if (others.length) entries.push(["### Other replies", ...others].join("\n\n"));
  return ["## Decisions recorded after the request", ...entries].join("\n\n");
}

function openItems(result: AnalysisResponse, state: DecisionState): string {
  const settled = settledIds(state.decisions);
  const open = result.requirements.filter((r) => isOpen(r) && !settled.has(r.id));
  const listed = listedQuestions(result, state);
  const topics = openQuestions(topicsOf(result), state);
  const lines = listed.flatMap((question, index) => {
    const original = topics[index]!.topic.question?.question;
    return [
      `${index + 1}. ${questionLine(question)}`,
      ...(question.origin === "edited" ? [`   - Original AI question: ${inline(original!)}`] : []),
      ...open
        .filter((r) => question.requirement_ids.includes(r.id))
        .map((r) => `   - ${finding(r)}`),
    ];
  });
  const asked = new Set(listed.flatMap((q) => q.requirement_ids));
  const alone = open.filter((r) => !asked.has(r.id)).map((r) => `- ${finding(r)}`);
  return [
    "## Still open",
    ...(lines.length ? [lines.join("\n")] : []),
    ...(alone.length ? ["Open items without a question:", alone.join("\n")] : []),
    ...(open.length ? [] : [NOTHING_OPEN]),
  ].join("\n\n");
}

const finding = (record: Requirement) =>
  `${record.id}, ${STATUS_LABELS[record.status].toLowerCase()} in the AI analysis: ${inline(record.claim)}`;

/** Keeps the line breaks of a reply without letting it become headings or lists. */
function blockquote(text: string): string {
  return text
    .trim()
    .split(/\r\n?|\n/)
    .map((line) => `> ${inline(line)}`.trimEnd())
    .join("  \n");
}

/** Keeps text on one line and stops it from becoming HTML, a link, an image, a heading or a list. */
function inline(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\<[]/g, "\\$&")
    .replace(/^[#>+*=|~`-]/, "\\$&")
    .replace(/^(\d+)([.)])/, "$1\\$2");
}
