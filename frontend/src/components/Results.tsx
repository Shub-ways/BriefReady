import { type KeyboardEvent, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import { briefMarkdown, checklistMarkdown } from "../lib/exports";
import {
  BRIEF_SECTIONS,
  briefItems,
  CHECKLIST_GROUPS,
  checklistItems,
  workingCopyReducer,
} from "../lib/workingCopy";
import { Icon } from "./Icon";
import { QuestionsView } from "./QuestionsView";
import { type Filter, requirementElementId, RequirementsView } from "./RequirementsView";
import { type Selection, SourcePanel } from "./SourcePanel";
import { WorkingCopyView } from "./WorkingCopyView";

const TABS = [
  { id: "requirements", title: "Requirements" },
  { id: "questions", title: "Questions" },
  { id: "brief", title: "Brief" },
  { id: "checklist", title: "Checklist" },
] as const;

type TabId = (typeof TABS)[number]["id"];

interface Props {
  result: AnalysisResponse;
  /** The editor now holds different text from what was analyzed. */
  outdated: boolean;
}

export function Results({ result, outdated }: Props) {
  const [tab, setTab] = useState<TabId>("requirements");
  const [filter, setFilter] = useState<Filter>("all");
  const [selection, setSelection] = useState<Selection | null>(null);
  // A new object each time, so opening the same requirement twice still moves to it.
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const generatedBrief = useMemo(() => briefItems(result), [result]);
  const generatedChecklist = useMemo(() => checklistItems(result), [result]);
  const [brief, editBrief] = useReducer(workingCopyReducer, generatedBrief);
  const [checklist, editChecklist] = useReducer(workingCopyReducer, generatedChecklist);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    if (!target) return;
    const element = document.getElementById(requirementElementId(target.id));
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "center" });
  }, [target]);

  function openRequirement(id: string) {
    setTab("requirements");
    setFilter("all");
    setTarget({ id });
  }

  function moveBetweenTabs(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length]!;
    setTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  const reviewFailed = result.issues.some((issue) => issue.code === "stage_failed");
  const unavailable = (
    <p className="empty">
      There is no {tab} for this result, because the AI review did not finish and nothing could be
      confirmed. Analyze the request again to get one.
    </p>
  );

  return (
    <section className="results" aria-labelledby="results-title">
      <h2 id="results-title" ref={heading} tabIndex={-1}>
        {result.state === "partial" ? "Partial results" : "Results"}
      </h2>
      {outdated && (
        <p className="notice info">
          <Icon name="info" />
          <span>
            These results are for the request as it was when you analyzed it, not for the text now
            in the editor.
          </span>
        </p>
      )}
      {result.state === "partial" && (
        <div className="notice warning">
          <Icon name="warning" />
          <div>
            <p>
              <strong>
                {reviewFailed
                  ? "Treat everything here as unconfirmed."
                  : "Some of the analysis was left out."}
              </strong>
            </p>
            <ul>
              {result.issues.map((issue) => (
                <li key={`${issue.stage}-${issue.code}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <p className="limits">
        Quotes are matched to the request exactly, by code.{" "}
        {reviewFailed
          ? "The interpretations come from AI and were not reviewed. "
          : "The interpretations are AI-reviewed but can still be wrong, and requirements can be missing. "}
        {reviewFailed
          ? "Do not base a commitment on them."
          : "Review the brief yourself before you commit to it."}
      </p>

      <div className="tabs" role="tablist" aria-label="Results" onKeyDown={moveBetweenTabs}>
        {TABS.map(({ id, title }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="tab-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {title}
          </button>
        ))}
      </div>

      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "requirements" && (
          <div className="explorer">
            <RequirementsView
              requirements={result.requirements}
              filter={filter}
              onFilterChange={setFilter}
              selection={selection}
              onSelect={setSelection}
            />
            <SourcePanel
              text={result.original_text}
              requirements={result.requirements}
              selection={selection}
              onReturn={openRequirement}
            />
          </div>
        )}
        {tab === "questions" && (
          <QuestionsView
            questions={result.questions}
            requirements={result.requirements}
            onOpenRequirement={openRequirement}
          />
        )}
        {tab === "brief" &&
          (result.brief ? (
            <WorkingCopyView
              name="brief"
              intro="Assembled from the requirements. The export also includes the client questions."
              items={brief}
              generated={generatedBrief}
              dispatch={editBrief}
              groups={BRIEF_SECTIONS}
              addTo={() => true}
              markdown={briefMarkdown(brief, result.questions, result)}
            />
          ) : (
            unavailable
          ))}
        {tab === "checklist" &&
          (result.checklist ? (
            <WorkingCopyView
              name="checklist"
              intro="What to deliver, based on confirmed requirements only. Exclusions and open decisions are not listed."
              items={checklist}
              generated={generatedChecklist}
              dispatch={editChecklist}
              groups={CHECKLIST_GROUPS}
              addTo={(id) => id === "added"}
              markdown={checklistMarkdown(checklist, result)}
            />
          ) : (
            unavailable
          ))}
      </div>
    </section>
  );
}
