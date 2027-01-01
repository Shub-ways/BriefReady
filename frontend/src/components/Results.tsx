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
  download,
  downloadMarkdown,
  listedQuestions,
  openQuestionsMarkdown,
  recordMarkdown,
  removedLines,
} from "../lib/exports";
import { exportName, type Origin } from "../lib/origin";
import { checkedProjectText, projectText, type ProjectWork } from "../lib/project";
import {
  DEFAULT_VIEW,
  type Filter,
  projectTitle,
  titleOf,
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
import { FilesView } from "./FilesView";
import { Icon } from "./Icon";
import { OriginNotice } from "./OriginNotice";
import { QuestionsView } from "./QuestionsView";
import {
  type CameFrom,
  requirementElementId,
  RequirementsView,
  STATUS_ICONS,
} from "./RequirementsView";
import { SaveProject } from "./SaveProject";
import { quotesOf, type Selection, SourcePanel } from "./SourcePanel";
import { decisionElementId, topicElementId } from "./TopicCard";
import { VoiceKey } from "./VoiceKey";
import { type SaveState, WorkingCopyView } from "./WorkingCopyView";

const STAGES = [
  { id: "understand", title: "Understand", first: "requirements" },
  { id: "decide", title: "Decide", first: "questions" },
  { id: "deliver", title: "Deliver", first: "brief" },
] as const;

/** The parts of the last stage. */
const DOCUMENTS = [
  { id: "brief", title: "Brief" },
  { id: "checklist", title: "Checklist" },
  { id: "files", title: "Exports" },
] as const;

type DocumentId = (typeof DOCUMENTS)[number]["id"];
type TabId = "requirements" | "questions" | DocumentId;

const SUMMARY: { id: Filter; title: string; hint: string }[] = [
  { id: "all", title: "All", hint: "Everything found" },
  { id: "confirmed", title: STATUS_LABELS.confirmed, hint: "Stated in the request" },
  { id: "unclear", title: STATUS_LABELS.unclear, hint: "Mentioned, but not safe to act on" },
  { id: "missing", title: STATUS_LABELS.missing, hint: "Not mentioned, needs a decision" },
];

/** Says whose results these are, so that saved ones never read as fresh. */
function resultsTitle({ state }: AnalysisResponse, { source, isExample }: Origin): string {
  const name = state === "partial" ? "Partial results" : "Results";
  if (isExample) return `${name} of the saved example`;
  return source === "file" ? `${name} from the project file` : name;
}

const saveState = (current: string, generated: string, downloaded: string): SaveState =>
  current === generated ? "unchanged" : current === downloaded ? "downloaded" : "unsaved";

interface Props {
  result: AnalysisResponse;
  origin: Origin;
  /** What an opened project file restores. Null starts without any work. */
  work: ProjectWork | null;
  /** The editor now holds different text from what was analyzed. */
  outdated: boolean;
  /** Buttons for the request itself, shown next to the project title. */
  actions: ReactNode;
  /** Whether leaving now would lose edits or review marks. */
  onUnsavedChange: (unsaved: boolean) => void;
}

export function Results(props: Props) {
  const { result, origin, work, outdated, actions, onUnsavedChange } = props;
  const [tab, setTab] = useState<TabId>("requirements");
  // Coming back to the last stage opens the document that was open before.
  const [lastDocument, setLastDocument] = useState<DocumentId>("brief");
  const stage = tab === "requirements" ? "understand" : tab === "questions" ? "decide" : "deliver";
  // Where a jump to a requirement came from, so that the user can go back to it.
  const [cameFrom, setCameFrom] = useState<CameFrom | null>(null);
  const [withSources, setWithSources] = useState(true);
  const [ownTitle, setOwnTitle] = useState(work?.title ?? null);
  const title = useMemo(() => titleOf(result, ownTitle), [result, ownTitle]);
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [selection, setSelection] = useState<Selection | null>(null);
  // Small screens fold the less common actions away.
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The user's own marks. They live here, apart from the records, which never change.
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(new Set(work?.reviewed));
  // A new object each time, so opening the same requirement twice still moves to it.
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  // The user's record of replies and decisions, also apart from the analysis.
  const [record, setRecord] = useState(work?.record ?? NO_DECISIONS);
  const { decisions } = record;
  const [decisionTarget, setDecisionTarget] = useState<{ elementId: string } | null>(null);

  const generatedBrief = useMemo(() => briefItems(result), [result]);
  const generatedChecklist = useMemo(() => checklistItems(result), [result]);
  const [brief, editBrief] = useReducer(workingCopyReducer, work?.brief ?? generatedBrief);
  const [checklist, editChecklist] = useReducer(
    workingCopyReducer,
    work?.checklist ?? generatedChecklist,
  );
  const decided = useMemo(
    () => ({
      brief: decidedBriefLines(result, decisions),
      checklist: decidedChecklistLines(result, decisions),
    }),
    [result, decisions],
  );
  const questions = listedQuestions(result, record);
  const briefText = briefMarkdown(brief, questions, result, record, origin, title);
  const checklistText = checklistMarkdown(checklist, result, record, origin, title);
  const recordText = recordMarkdown(result, record, origin);
  const [downloaded, setDownloaded] = useState({ brief: "", checklist: "", record: "" });
  // Compares the exports, so that an empty added line does not count as work to lose.
  const generated = useMemo(
    () => ({
      brief: briefMarkdown(
        generatedBrief,
        listedQuestions(result, NO_DECISIONS),
        result,
        NO_DECISIONS,
        origin,
        projectTitle(result),
      ),
      checklist: checklistMarkdown(
        generatedChecklist,
        result,
        NO_DECISIONS,
        origin,
        projectTitle(result),
      ),
      record: recordMarkdown(result, NO_DECISIONS, origin),
    }),
    [generatedBrief, generatedChecklist, result, origin],
  );
  // Everything a project file would hold, to compare with the one last opened or saved.
  const project = {
    result,
    origin,
    work: { title: ownTitle, reviewed: [...reviewed], record, brief, checklist },
  };
  const contents = projectText(project, "");
  const [savedContents, setSavedContents] = useState(work ? contents : null);
  const [saving, setSaving] = useState<"asking" | "failed" | null>(null);
  const isSaved = contents === savedContents;
  const documentState = (current: string, original: string, file: string): SaveState => {
    const state = saveState(current, original, file);
    return state === "unsaved" && isSaved ? "saved" : state;
  };
  const briefState = documentState(briefText, generated.brief, downloaded.brief);
  const checklistState = documentState(checklistText, generated.checklist, downloaded.checklist);
  const hasDraft = Object.values(record.drafts).some((d) => d.outcome || d.text || d.condition);

  const unsaved =
    !isSaved &&
    (briefState === "unsaved" ||
      checklistState === "unsaved" ||
      saveState(recordText, generated.record, downloaded.record) === "unsaved" ||
      hasDraft ||
      reviewed.size > 0);
  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  function saveProject() {
    const text = checkedProjectText(project, new Date().toISOString());
    if (text === null) return setSaving("failed");
    download(exportName(origin, "project.json"), text, "application/json");
    setSavedContents(contents);
    closeSave();
  }

  function downloadBrief() {
    downloadMarkdown(exportName(origin, "brief.md"), briefText);
    setDownloaded((d) => ({ ...d, brief: briefText }));
  }

  function downloadChecklist() {
    downloadMarkdown(exportName(origin, "checklist.md"), checklistText);
    setDownloaded((d) => ({ ...d, checklist: checklistText }));
  }

  function downloadRecord() {
    downloadMarkdown(exportName(origin, "decision-record.md"), recordText);
    setDownloaded((d) => ({ ...d, record: recordText }));
  }

  function closeSave() {
    setSaving(null);
    saveButton.current?.focus();
  }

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
    setCameFrom(null);
    if (id !== "requirements" && id !== "questions") setLastDocument(id);
  }

  const openStage = (next: (typeof STAGES)[number]) =>
    changeTab(next.id === "deliver" ? lastDocument : next.first);

  function showItem(id: string) {
    if (!isVisible(id)) setView((v) => ({ ...v, status: "all", review: "all" }));
  }

  function openRequirement(id: string) {
    changeTab("requirements");
    showItem(id);
    setTarget({ id });
    const topic = tab === "questions" && topicsOf(result).find((t) => t.requirements.some((r) => r.id === id));
    if (topic) {
      const onReturn = () => {
        changeTab("questions");
        setDecisionTarget({ elementId: topicElementId(topic.id) });
      };
      setCameFrom({ id, label: `Back to ${topic.question ? "question" : "item"} ${topic.id}`, onReturn });
    } else if (tab !== "requirements") {
      setCameFrom({
        id,
        label: `Back to the ${tab}`,
        onReturn: () => {
          changeTab(tab);
          setTimeout(() => document.getElementById(`tab-${tab}`)?.focus());
        },
      });
    }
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
    const index = STAGES.findIndex((s) => s.id === stage);
    const last = STAGES.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    openStage(STAGES[next]!);
    document.getElementById(`tab-${STAGES[next]!.id}`)?.focus();
  }

  const settled = settledIds(decisions);
  const undecided = result.requirements.filter((r) => isOpen(r) && !settled.has(r.id)).length;
  const openItems = result.requirements.filter(isOpen).length;
  const stageHints = {
    understand: `${result.requirements.length} AI findings`,
    decide: openItems ? `${undecided} of ${openItems} still open` : "No open items",
    deliver: "Your documents",
  };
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
    <section className={`results on-${stage}`} aria-labelledby="results-title">
      <div className="project-header">
        <div>
          <h1 className={title.isQuote ? "quoted" : undefined}>
            {title.isQuote ? `“${title.text}”` : title.text}
          </h1>
          <p className="hint">{title.source}</p>
        </div>
        <div className="actions">
          <button
            ref={saveButton}
            type="button"
            className="button"
            aria-expanded={saving !== null}
            onClick={() => (saving ? closeSave() : setSaving("asking"))}
          >
            <Icon name="save" /> Save project
          </button>
          {actions && (
            <>
              <button
                type="button"
                className="button more-toggle"
                aria-expanded={menuOpen}
                aria-controls="more-actions"
                onClick={() => setMenuOpen(!menuOpen)}
              >
                More
              </button>
              <div id="more-actions" className={menuOpen ? "more-actions open" : "more-actions"}>
                {actions}
              </div>
            </>
          )}
        </div>
      </div>
      {saving && (
        <SaveProject failed={saving === "failed"} onSave={saveProject} onClose={closeSave} />
      )}
      {outdated && (
        <p className="notice info">
          <Icon name="info" />
          <span>
            These results are for the request as it was when you analyzed it, not for the text now
            in the editor.
          </span>
        </p>
      )}
      <OriginNotice origin={origin} />
      {result.state === "partial" && (
        // Open where the findings are. The headline stays on every screen.
        <details key={stage} className="notice warning" open={stage === "understand"}>
          <summary>
            <Icon name="warning" />
            <strong>
              {reviewFailed
                ? "Treat everything here as unconfirmed."
                : "Some of the analysis was left out."}
            </strong>{" "}
            Partial analysis
          </summary>
          <ul>
            {result.issues.map((issue) => (
              <li key={`${issue.stage}-${issue.code}`}>{issue.message}</li>
            ))}
          </ul>
        </details>
      )}

      {/* Announced on arrival. On screen, the title, the label and the notices say the same. */}
      <h2 id="results-title" ref={heading} tabIndex={-1} className="visually-hidden">
        {resultsTitle(result, origin)}
      </h2>
      <div className="tabs" role="tablist" aria-label="Steps" onKeyDown={moveBetweenTabs}>
        {STAGES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={stage === item.id}
            aria-controls="tab-panel"
            tabIndex={stage === item.id ? 0 : -1}
            onClick={() => openStage(item)}
          >
            {item.title} <small>{stageHints[item.id]}</small>
          </button>
        ))}
      </div>

      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${stage}`}>
        {tab === "requirements" && (
          <div className="overview">
            <div className="summary" role="group" aria-label="Filter by status">
              {SUMMARY.map(({ id, title, hint }) => (
                <div key={id} className={`summary-card ${id}`}>
                  <button
                    type="button"
                    aria-pressed={view.status === id}
                    aria-describedby={`summary-${id}`}
                    onClick={() => setView((v) => ({ ...v, status: id }))}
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
                {origin.source === "file"
                  ? "Quotes were matched to the request again when the file was opened."
                  : "Quotes are matched to the request exactly, by code."}{" "}
                {origin.source === "file"
                  ? "The interpretations are as the file states them. They can be wrong, and requirements can be missing. Review the brief yourself before you commit to it."
                  : reviewFailed
                    ? "The interpretations come from AI and were not reviewed. Do not base a commitment on them."
                    : "The interpretations are AI-reviewed but can still be wrong, and requirements can be missing. Review the brief yourself before you commit to it."}
              </span>
            </p>
            {hasRecords(record) && (
              <p className="limits">
                <Icon name="edit" />
                <span>
                  The counts above are the AI findings, and your records never change them. Open
                  items without a recorded outcome: {undecided}.
                </span>
              </p>
            )}
            <VoiceKey />
          </div>
        )}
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
              cameFrom={cameFrom}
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
            origin={origin}
            state={record}
            dispatch={decide}
            onOpenRequirement={openRequirement}
            onDownloadRecord={downloadRecord}
          />
        )}
        {stage === "deliver" && (
          <div className="documents" role="group" aria-label="Documents">
            {DOCUMENTS.map(({ id, title }) => (
              <button
                key={id}
                type="button"
                id={`tab-${id}`}
                aria-pressed={tab === id}
                onClick={() => changeTab(id)}
              >
                {title}
              </button>
            ))}
          </div>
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
              onDownload={downloadBrief}
              result={result}
              origin={origin}
              onOpenRequirement={openRequirement}
              onOpenDecision={openDecision}
              title={title}
              ownTitle={ownTitle}
              onTitleChange={setOwnTitle}
              state={record}
              withSources={withSources}
              onSourcesChange={setWithSources}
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
              onDownload={downloadChecklist}
              result={result}
              origin={origin}
              onOpenRequirement={openRequirement}
              onOpenDecision={openDecision}
              title={title}
              ownTitle={ownTitle}
              onTitleChange={setOwnTitle}
              state={record}
              withSources={withSources}
              onSourcesChange={setWithSources}
            >
              <ChecklistProgress lines={shownLines(checklist, decided.checklist, decisions)} />
            </WorkingCopyView>
          ) : (
            unavailable
          ))}
        {tab === "files" && (
          <FilesView
            files={[
              {
                title: "Project brief",
                hint: "Your working copy with its sources, open questions and warnings. Markdown.",
                action: "Download .md",
                onDownload: result.brief && downloadBrief,
              },
              {
                title: "Deliverables checklist",
                hint: "What to deliver, with ticks. Required, conditional and optional work apart. Markdown.",
                action: "Download .md",
                onDownload: result.checklist && downloadChecklist,
              },
              {
                title: "Decision record",
                hint: "Every reply and decision, its history, and what is still open. Markdown.",
                action: "Download .md",
                onDownload: downloadRecord,
              },
              {
                title: "Open questions",
                hint: "Only what still waits for an answer, for your own follow-up. Markdown.",
                action: "Download .md",
                onDownload: () =>
                  downloadMarkdown(
                    exportName(origin, "open-questions.md"),
                    openQuestionsMarkdown(result, record, origin),
                  ),
              },
              {
                title: "Project file",
                hint: "Everything above and your unfinished work, to continue later. JSON.",
                action: "Save",
                onDownload: () => setSaving("asking"),
              },
            ]}
          />
        )}
      </div>
    </section>
  );
}
