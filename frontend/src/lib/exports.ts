import type { AnalysisResponse, ClarificationQuestion } from "../contracts/generated";
import {
  BRIEF_SECTIONS,
  briefItems,
  CHECKLIST_GROUPS,
  checklistItems,
  provenance,
  type WorkingItem,
} from "./workingCopy";

export const REVIEW_NOTE =
  "Prepared with BriefReady. The AI may have misread or missed requirements, so check this " +
  "against the client's original request before agreeing to it.";
const EDIT_NOTE = "Lines marked *edited* or *added* were written by the user and not verified.";

export function briefMarkdown(
  items: WorkingItem[],
  questions: ClarificationQuestion[],
  result: AnalysisResponse,
): string {
  const sections = BRIEF_SECTIONS.map(({ id, title }) => {
    const lines = visible(items, id).map((item) => `- ${line(item)}`);
    return `## ${title}\n\n${lines.join("\n") || "None identified."}`;
  });
  const asked = questions.map(
    (q, index) => `${index + 1}. **${q.priority}** ${inline(q.question)} (${q.requirement_ids.join(", ")})`,
  );
  sections.push(`## Questions for the client\n\n${asked.join("\n") || "None."}`);
  return assemble("Project brief", sections, items, briefItems(result), result);
}

export function checklistMarkdown(items: WorkingItem[], result: AnalysisResponse): string {
  const sections = CHECKLIST_GROUPS.flatMap(({ id, title }) => {
    const lines = visible(items, id).map((item) => `- [${item.done ? "x" : " "}] ${line(item)}`);
    return lines.length ? [`## ${title}\n\n${lines.join("\n")}`] : [];
  });
  const body = sections.length ? sections : ["No items."];
  return assemble("Deliverables checklist", body, items, checklistItems(result), result);
}

/** Plain text to send to the client, so it leaves out internal IDs and priorities. */
export function questionList(questions: ClarificationQuestion[]): string {
  return questions.map((q, index) => `${index + 1}. ${q.question}`).join("\n");
}

export function downloadMarkdown(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function assemble(
  title: string,
  sections: string[],
  items: WorkingItem[],
  generated: WorkingItem[],
  result: AnalysisResponse,
): string {
  const kept = items.filter((item) => item.text.trim());
  const removed = generated.filter((g) => !kept.some((item) => item.key === g.key)).length;
  const notes = [REVIEW_NOTE];
  if (kept.some(provenance)) notes.push(EDIT_NOTE);
  if (removed) {
    notes.push(`${removed} generated ${removed === 1 ? "line was" : "lines were"} removed by the user.`);
  }
  const partial =
    result.state === "partial"
      ? [`**Partial analysis.** ${result.issues.map((issue) => issue.message).join(" ")}`]
      : [];
  return `${[`# ${title}`, ...partial, ...sections, "---", notes.join(" ")].join("\n\n")}\n`;
}

function visible(items: WorkingItem[], group: string): WorkingItem[] {
  return items.filter((item) => item.group === group && item.text.trim());
}

function line(item: WorkingItem): string {
  const origin = provenance(item);
  const ids = item.requirementIds.length ? ` (${item.requirementIds.join(", ")})` : "";
  return `${inline(item.text)}${ids}${origin ? ` *${origin}*` : ""}`;
}

/** Keeps text on one line and stops it from becoming an HTML tag, a link or an image. */
function inline(text: string): string {
  return text.trim().replace(/\s+/g, " ").replace(/[\\<[]/g, "\\$&");
}
