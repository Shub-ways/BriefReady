import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { AnalysisResponse } from "../contracts/generated";
import {
  type DecisionAction,
  decisionFor,
  decisionReducer,
  hasRecords,
  isOpen,
  NO_DECISIONS,
  settledIds,
  topicsOf,
} from "../lib/decisions";
import {
  briefMarkdown,
  checklistMarkdown,
  downloadMarkdown,
  listedQuestions,
  recordMarkdown,
  removedLines,
} from "../lib/exports";
import {
  DEFAULT_VIEW,
  type Filter,
  projectTitle,
  STATUS_LABELS,
  type View,
  visibleGroups,
} from "../lib/requirements";
import {
  BRIEF_SECTIONS,
  briefItems,
  CHECKLIST_GROUPS,
  checklistItems,
  DECIDED,
  decidedBriefLines,
  decidedChecklistLines,
  shownLines,
  withDecisions,
  workingCopyReducer,
} from "../lib/workingCopy";
import { ChecklistProgress } from "./ChecklistProgress";
import { DecisionLog } from "./DecisionLog";
import { Icon } from "./Icon";
import { QuestionsView } from "./QuestionsView";
import { requirementElementId, RequirementsView, STATUS_ICONS } from "./RequirementsView";
import { quotesOf, type Selection, SourcePanel } from "./SourcePanel";
import { decisionElementId, topicElementId } from "./TopicCard";
import { type SaveState, WorkingCopyView } from "./WorkingCopyView";

const TABS = [
  { id: "requirements", title: "Requirements" },
  { id: "questions", title: "Questions" },
  { id: "brief", title: "Brief" },
  { id: "checklist", title: "Checklist" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const SUMMARY: { id: Filter; title: string; hint: string }[] = [
  { id: "all", title: "All", hint: "Everything found" },
  { id: "confirmed", title: STATUS_LABELS.confirmed, hint: "Stated in the request" },
  { id: "unclear", title: STATUS_LABELS.unclear, hint: "Mentioned, but not safe to act on" },
  { id: "missing", title: STATUS_LABELS.missing, hint: "Not mentioned, needs a decision" },
];

const saveState = (current: string, generated: string, downloaded: string): SaveState =>
  current === generated ? "unchanged" : current === downloaded ? "downloaded" : "unsaved";

interface Props {
  result: AnalysisResponse;
  /** The editor now holds different text from what was analyzed. */
  outdated: boolean;
  /** Buttons for the request itself, shown next to the project title. */
  actions: ReactNode;
  /** Whether leaving now would lose edits or review marks. */
  onUnsavedChange: (unsaved: boolean) => void;
}

export function Results({ result, outdated, actions, onUnsavedChange }: Props) {
  const [tab, setTab] = useState<TabId>("requirements");
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The user's own marks. They live here, apart from the records, which never change.
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(new Set());
  // A new object each time, so opening the same requirement twice still moves to it.
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // The user's record of replies and decisions, also apart from the analysis.
  const [record, setRecord] = useState(NO_DECISIONS);
  const { decisions } = record;
  const [decisionTarget, setDecisionTarget] = useState<{ elementId: string } | null>(null);

  const generatedBrief = useMemo(() => briefItems(result), [result]);
  const generatedChecklist = useMemo(() => checklistItems(result), [result]);
  const [brief, editBrief] = useReducer(workingCopyReducer, generatedBrief);
  const [checklist, editChecklist] = useReducer(workingCopyReducer, generatedChecklist);
  const decided = useMemo(
    () => ({
      brief: decidedBriefLines(result, decisions),
      checklist: decidedChecklistLines(result, decisions),
    }),
    [result, decisions],
  );
  const questions = listedQuestions(result, record);
  const briefText = briefMarkdown(brief, questions, result, record);
  const checklistText = checklistMarkdown(checklist, result, record);
  const recordText = recordMarkdown(result, record);
  const [downloaded, setDownloaded] = useState({ brief: "", checklist: "", record: "" });
  // Compares the exports, so that an empty added line does not count as work to lose.
  const generated = useMemo(
    () => ({
      brief: briefMarkdown(generatedBrief, result.questions, result),
      checklist: checklistMarkdown(generatedChecklist, result),
      record: recordMarkdown(result, NO_DECISIONS),
    }),
    [generatedBrief, generatedChecklist, result],
  );
  const briefState = saveState(briefText, generated.brief, downloaded.brief);
  const checklistState = saveState(checklistText, generated.checklist, downloaded.checklist);
  const hasDraft = Object.values(record.drafts).some((d) => d.outcome || d.text || d.condition);

  const unsaved =
    briefState === "unsaved" ||
    checklistState === "unsaved" ||
    saveState(recordText, generated.record, downloaded.record) === "unsaved" ||
    hasDraft ||
    reviewed.size > 0;
  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  const title = useMemo(() => projectTitle(result), [result]);
  const groups = useMemo(
    () => visibleGroups(result.requirements, view, reviewed),
    [result, view, reviewed],
  );
  const visible = groups.flatMap((group) => group.records);
  const isVisible = (id: string) => visible.some((record) => record.id === id);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    if (!target) return;
    const element = document.getElementById(requirementElementId(target.id));
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "center" });
  }, [target]);

  useEffect(() => {
    if (!decisionTarget) return;
    const element = document.getElementById(decisionTarget.elementId);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "start" });
  }, [decisionTarget]);

  useEffect(() => {
    if (!selection) return;
    // On narrow screens the source covers the lower part, so the item goes to the top.
    const wide = window.matchMedia("(min-width: 900px)").matches;
    document
      .getElementById(requirementElementId(selection.requirement.id))
      ?.scrollIntoView({ block: wide ? "nearest" : "start" });
  }, [selection]);

  function changeTab(id: TabId) {
    setTab(id);
    setSheetOpen(false);
  }

  function showItem(id: string) {
    if (!isVisible(id)) setView((v) => ({ ...v, status: "all", review: "all" }));
  }

  function openRequirement(id: string) {
    changeTab("requirements");
    showItem(id);
    setTarget({ id });
  }

  /** Records a reply or decision, and brings the brief and checklist up to date with it. */
  function decide(action: DecisionAction) {
    const next = decisionReducer(record, action);
    setRecord(next);
    if (next.decisions === decisions) return;
    editBrief({ type: "sync", lines: decidedBriefLines(result, next.decisions) });
    editChecklist({ type: "sync", lines: decidedChecklistLines(result, next.decisions) });
  }

  function openDecision(id: string) {
    changeTab("questions");
    setDecisionTarget({ elementId: decisionElementId(id) });
  }

  /** Goes to where the decision for a requirement is, or can be made. */
  function openTopic(requirementId: string) {
    const existing = decisionFor(decisions, requirementId);
    if (existing) return openDecision(existing.id);
    const topic = topicsOf(result).find((t) => t.requirements.some((r) => r.id === requirementId));
    changeTab("questions");
    if (topic) setDecisionTarget({ elementId: topicElementId(topic.id) });
  }

  function select(next: Selection) {
    showItem(next.requirement.id);
    setSelection(next);
    setSheetOpen(true);
  }

  function toggleReviewed(id: string) {
    const next = new Set(reviewed);
    if (!next.delete(id)) next.add(id);
    setReviewed(next);
    if (view.review === "all" || !document.activeElement?.closest(".requirement")) return;
    // The filter now hides this item, so keyboard focus moves on to its neighbour.
    const index = visible.findIndex((record) => record.id === id);
    const neighbour = visible[index + 1] ?? visible[index - 1];
    if (neighbour) setTarget({ id: neighbour.id });
    else document.getElementById("review-filter")?.focus();
  }

  function moveBetweenTabs(event: KeyboardEvent) {
    const index = TABS.findIndex((t) => t.id === tab);
    const last = TABS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const { id } = TABS[next]!;
    changeTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  }

  const settled = settledIds(decisions);
  const undecided = result.requirements.filter((r) => isOpen(r) && !settled.has(r.id)).length;
  const reviewFailed = result.issues.some((issue) => issue.code === "stage_failed");
  const count = (filter: Filter) =>
    filter === "all"
      ? result.requirements.length
      : result.requirements.filter((r) => r.status === filter).length;
  const unavailable = (
    <p className="card empty">
      There is no {tab} for this result, because the AI review did not finish and nothing could be
      confirmed. Analyze the request again to get one.
    </p>
  );

  return (
    <section className="results" aria-labelledby="results-title">
      <div className="project-header">
        <div>
          <h1 className={title.isQuote ? "quoted" : undefined}>
            {title.isQuote ? `“${title.text}”` : title.text}
          </h1>
          <p className="hint">{title.source}</p>
        </div>
        <div className="actions">{actions}</div>
      </div>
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

      <div className="overview">
        <h2 id="results-title" ref={heading} tabIndex={-1}>
          {result.state === "partial" ? "Partial results" : "Results"}
        </h2>
        <div className="summary" role="group" aria-label="Filter by status">
          {SUMMARY.map(({ id, title, hint }) => (
            <div key={id} className={`summary-card ${id}`}>
              <button
                type="button"
                aria-pressed={tab === "requirements" && view.status === id}
                aria-describedby={`summary-${id}`}
                onClick={() => {
                  changeTab("requirements");
                  setView((v) => ({ ...v, status: id }));
                }}
              >
                <span>
                  {id !== "all" && <Icon name={STATUS_ICONS[id]} />}
                  {title}
                </span>{" "}
                <strong>{count(id)}</strong>
              </button>
              <p id={`summary-${id}`}>{hint}</p>
            </div>
          ))}
        </div>
        <p className="limits">
          <Icon name="info" />
          <span>
            Quotes are matched to the request exactly, by code.{" "}
            {reviewFailed
              ? "The interpretations come from AI and were not reviewed. Do not base a commitment on them."
              : "The interpretations are AI-reviewed but can still be wrong, and requirements can be missing. Review the brief yourself before you commit to it."}
          </span>
        </p>
        {hasRecords(record) && (
          <p className="limits">
            <Icon name="edit" />
            <span>
              The counts above are the AI findings, and your records never change them. Open items
              without a recorded outcome: {undecided}.
            </span>
          </p>
        )}
      </div>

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
            onClick={() => changeTab(id)}
          >
            {title}
          </button>
        ))}
      </div>

      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "requirements" && (
          <div className="explorer">
            <RequirementsView
              groups={groups}
              total={result.requirements.length}
              view={view}
              onViewChange={(change) => setView((v) => ({ ...v, ...change }))}
              selection={selection}
              onSelect={select}
              reviewed={reviewed}
              onToggleReviewed={toggleReviewed}
              decisions={decisions}
              onDecide={openTopic}
            />
            <SourcePanel
              text={result.original_text}
              requirements={result.requirements}
              stops={quotesOf(visible)}
              selection={selection}
              onSelect={select}
              onReturn={openRequirement}
              reviewed={reviewed}
              onToggleReviewed={toggleReviewed}
              open={sheetOpen}
              onOpenChange={setSheetOpen}
            />
          </div>
        )}
        {tab === "questions" && (
          <QuestionsView
            result={result}
            state={record}
            dispatch={decide}
            onOpenRequirement={openRequirement}
            onDownloadRecord={() => {
              downloadMarkdown("briefready-decision-record.md", recordText);
              setDownloaded((d) => ({ ...d, record: recordText }));
            }}
          />
        )}
        {tab === "brief" &&
          (result.brief ? (
            <WorkingCopyView
              name="brief"
              documentTitle="Project brief"
              intro="Assembled from the requirements. The export also includes the client questions."
              items={brief}
              generated={withDecisions(generatedBrief, decided.brief)}
              shown={shownLines(brief, decided.brief, decisions)}
              removed={removedLines(brief, withDecisions(generatedBrief, decided.brief), record)}
              decisions={decisions}
              questions={questions}
              dispatch={editBrief}
              groups={BRIEF_SECTIONS}
              addTo={(id) => id !== DECIDED}
              markdown={briefText}
              saveState={briefState}
              onDownloaded={() => setDownloaded((d) => ({ ...d, brief: briefText }))}
              result={result}
              onOpenRequirement={openRequirement}
              onOpenDecision={openDecision}
              appendix={
                <DecisionLog result={result} state={record} onOpenDecision={openDecision} />
              }
            />
          ) : (
            unavailable
          ))}
        {tab === "checklist" &&
          (result.checklist ? (
            <WorkingCopyView
              name="checklist"
              documentTitle="Deliverables checklist"
              intro={`What to deliver, based on ${
                settled.size
                  ? "confirmed requirements and on decisions you recorded, which are not verified"
                  : "confirmed requirements only"
              }. Exclusions and open decisions are not listed.`}
              items={checklist}
              generated={withDecisions(generatedChecklist, decided.checklist)}
              shown={shownLines(checklist, decided.checklist, decisions)}
              removed={removedLines(
                checklist,
                withDecisions(generatedChecklist, decided.checklist),
                record,
              )}
              decisions={decisions}
              questions={questions}
              dispatch={editChecklist}
              groups={CHECKLIST_GROUPS}
              addTo={(id) => id === "added"}
              markdown={checklistText}
              saveState={checklistState}
              onDownloaded={() => setDownloaded((d) => ({ ...d, checklist: checklistText }))}
              result={result}
              onOpenRequirement={openRequirement}
              onOpenDecision={openDecision}
            >
              <ChecklistProgress lines={shownLines(checklist, decided.checklist, decisions)} />
            </WorkingCopyView>
          ) : (
            unavailable
          ))}
      </div>
    </section>
  );
}
