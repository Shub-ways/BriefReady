import type { AnalysisResponse } from "../contracts/generated";
import { type DecisionAction, decisionReducer, NO_DECISIONS } from "../lib/decisions";
import { LIVE } from "../lib/origin";
import type { Project } from "../lib/project";
import {
  briefItems,
  checklistItems,
  decidedBriefLines,
  decidedChecklistLines,
  type WorkingAction,
  workingCopyReducer,
} from "../lib/workingCopy";

export function newProject(result: AnalysisResponse, origin = LIVE): Project {
  const work = {
    title: null,
    reviewed: [],
    record: NO_DECISIONS,
    brief: briefItems(result),
    checklist: checklistItems(result),
  };
  return { result, origin, work };
}

/** Does what Results.tsx does with one action of the user. */
export function decide(project: Project, action: DecisionAction): Project {
  const { result, work } = project;
  const record = decisionReducer(work.record, action);
  const { decisions } = record;
  return edit(
    edit({ ...project, work: { ...work, record } }, "brief", {
      type: "sync",
      lines: decidedBriefLines(result, decisions),
    }),
    "checklist",
    { type: "sync", lines: decidedChecklistLines(result, decisions) },
  );
}

export function edit(project: Project, list: "brief" | "checklist", action: WorkingAction): Project {
  const { work } = project;
  return { ...project, work: { ...work, [list]: workingCopyReducer(work[list], action) } };
}
