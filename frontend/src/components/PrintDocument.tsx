import type { ReactNode } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import {
  changedReplies,
  decisionLine,
  decisionOrigin,
  decisionWarnings,
  type DecisionState,
  hasRecords,
  isOpen,
  OUTCOMES,
  repliesTo,
  replyTitle,
  settledIds,
  topicsOf,
} from "../lib/decisions";
import { DECISION_NOTE, type ListedQuestion, NOTHING_OPEN, REVIEW_NOTE } from "../lib/exports";
import { EXAMPLE_FACTS, EXAMPLE_LABEL } from "../lib/example";
import { FILE_LABEL, FILE_LIMITS, type Origin } from "../lib/origin";
import { type ProjectTitle, STATUS_LABELS } from "../lib/requirements";
import { type Conflict, DECIDED, OPEN, provenance, type ShownLine } from "../lib/workingCopy";
import { IdList } from "./IdList";

interface Props {
  kind: "brief" | "checklist";
  title: ProjectTitle;
  result: AnalysisResponse;
  origin: Origin;
  lines: ShownLine[];
  state: DecisionState;
  questions: readonly ListedQuestion[];
  /** Generated lines the user took out. */
  removed: number;
  /** Adds the quotes and the record of decisions at the end. */
  withSources: boolean;
}

/**
 * What is printed or saved as PDF: a document for the client, not the screen it was edited on.
 * It is hidden on screen. Warnings are never optional, unlike the sources at the end.
 */
export function PrintDocument(props: Props) {
  const { kind, title, result, origin, lines, state, questions, removed, withSources } = props;
  const written = lines.filter(({ item }) => item.text.trim());
  const inGroup = (...groups: string[]) => written.filter(({ item }) => groups.includes(item.group));
  const settled = settledIds(state.decisions);
  const open = result.requirements.filter((r) => isOpen(r) && !settled.has(r.id));
  const conflicts = written.filter((line) => line.conflict).length;
  const isEdited = title.isOwn || written.some(({ item }) => provenance(item));
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="paper" hidden>
      <header>
        <p className="paper-kind">{kind === "brief" ? "Project brief" : "Deliverables checklist"}</p>
        <h1>{title.isQuote ? `“${title.text}”` : title.text}</h1>
        <p className="paper-meta">Printed on {today}. Prepared with BriefReady, with AI assistance.</p>
      </header>

      {origin.isExample && (
        <Callout title={`${EXAMPLE_LABEL}.`}>{EXAMPLE_FACTS}</Callout>
      )}
      {origin.source === "file" && <Callout title={`${FILE_LABEL}.`}>{FILE_LIMITS}</Callout>}
      {result.state === "partial" && (
        <Callout title="Partial analysis.">{result.issues.map((i) => i.message).join(" ")}</Callout>
      )}
      {conflicts > 0 && (
        <Callout title="Not ready to send.">
          Lines that still need a choice: {conflicts}. They are marked below.
        </Callout>
      )}

      {kind === "brief" ? (
        <BriefSections
          inGroup={inGroup}
          questions={questions}
          openIds={open.map((r) => r.id)}
          hasOutcomes={settled.size > 0}
        />
      ) : (
        <ChecklistSections inGroup={inGroup} openCount={open.length} />
      )}

      <section className="paper-notes">
        <h2>About this document</h2>
        <p>{REVIEW_NOTE}</p>
        {hasRecords(state) && <p>{DECISION_NOTE}</p>}
        {decisionWarnings(state).map((warning) => (
          <p key={warning}>{warning}</p>
        ))}
        {isEdited && (
          <p>
            Text marked “edited” or “added”{title.isOwn ? ", and the title," : ""} was written by the
            preparer and not checked against the request.
          </p>
        )}
        {removed > 0 && <p>Generated lines the preparer removed: {removed}.</p>}
      </section>

      {withSources && hasRecords(state) && <Decisions result={result} state={state} />}
      {withSources && <Sources result={result} />}
    </div>
  );
}

function Callout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <p className="callout">
      <strong>{title}</strong> {children}
    </p>
  );
}

type InGroup = (...groups: string[]) => ShownLine[];

interface BriefProps {
  inGroup: InGroup;
  questions: readonly ListedQuestion[];
  openIds: string[];
  hasOutcomes: boolean;
}

function BriefSections({ inGroup, questions, openIds, hasOutcomes }: BriefProps) {
  const objective = inGroup("objective");
  const required = inGroup("confirmed_requirements");
  const decided = inGroup(DECIDED);
  const openLines = inGroup(OPEN);
  const others = [
    { title: "If the condition is met", empty: "conditional work", lines: inGroup("conditional") },
    { title: "Optional, not a commitment", empty: "optional work", lines: inGroup("optional") },
  ];
  const facts = [
    { title: "Not included", empty: "exclusions", lines: inGroup("exclusions") },
    { title: "Background and constraints", empty: "background or constraints", lines: inGroup("background") },
  ];
  const missing = [...others, ...facts].filter((s) => !s.lines.length).map((s) => s.empty);
  return (
    <>
      {openIds.length > 0 && (
        <Callout title="Still to be decided:">
          {openIds.length} {openIds.length === 1 ? "point" : "points"}, listed under “Open decisions”.
        </Callout>
      )}
      <section>
        <h2>Objective</h2>
        <Lines lines={objective} empty="The analysis did not find a confirmed objective." />
      </section>
      <section>
        <h2>Deliverables and scope</h2>
        <h3>Required</h3>
        <Lines lines={required} empty="No requirement was confirmed in the request." />
        {decided.length > 0 && (
          <>
            <h3>Required by later decisions, not verified</h3>
            <Lines lines={decided} />
          </>
        )}
        {others.map(({ title, lines }) => lines.length > 0 && (
          <div key={title}>
            <h3>{title}</h3>
            <Lines lines={lines} />
          </div>
        ))}
      </section>
      {facts.map(({ title, lines }) => lines.length > 0 && (
        <section key={title}>
          <h2>{title}</h2>
          <Lines lines={lines} />
        </section>
      ))}
      {missing.length > 0 && (
        <p className="paper-meta">Nothing is listed for: {missing.join(", ")}.</p>
      )}
      <section>
        <h2>Open decisions</h2>
        <Lines
          lines={openLines}
          empty={
            openIds.length
              ? `Removed from this document by the preparer, but still without an outcome: ${openIds.join(", ")}.`
              : hasOutcomes
                ? NOTHING_OPEN
                : "The analysis found no open points. It can miss some."
          }
        />
        {questions.length > 0 && (
          <>
            <h3>Questions for the client</h3>
            <ol className="paper-questions">
              {questions.map((q, index) => (
                <li key={index}>
                  {q.question} <Marks ids={q.requirement_ids} origin={q.origin ?? null} />
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </>
  );
}

function ChecklistSections({ inGroup, openCount }: { inGroup: InGroup; openCount: number }) {
  const groups = [
    { id: "required", title: "Required" },
    { id: "conditional", title: "If the condition is met" },
    { id: "optional", title: "Optional, not a commitment" },
    { id: "added", title: "Added by the preparer, not from the request" },
  ];
  const shown = groups.filter(({ id }) => inGroup(id).length);
  return (
    <>
      {shown.map(({ id, title }) => (
        <section key={id}>
          <h2>{title}</h2>
          <Lines lines={inGroup(id)} isChecklist />
        </section>
      ))}
      {!shown.length && <p>No items.</p>}
      <p className="paper-meta">
        Exclusions are not listed here.
        {openCount > 0 && ` Points still to be decided, also not listed: ${openCount}.`}
      </p>
    </>
  );
}

interface LinesProps {
  lines: ShownLine[];
  empty?: string;
  isChecklist?: boolean;
}

function Lines({ lines, empty, isChecklist }: LinesProps) {
  if (!lines.length) return <p className="paper-empty">{empty}</p>;
  return (
    <ul className={isChecklist ? "paper-lines boxes" : "paper-lines"}>
      {lines.map(({ item, conflict }) => (
        <li key={item.key}>
          {isChecklist && (
            <span className="box" role="img" aria-label={item.done ? "Done" : "Not done"}>
              {item.done && "✓"}
            </span>
          )}
          <div>
            {item.text.trim()}{" "}
            <Marks
              // The heading and the list of decisions may be absent, so each line says it itself.
              ids={[
                ...item.requirementIds,
                ...(item.decisionId ? [item.decisionId, "recorded decision, not verified"] : []),
              ]}
              origin={provenance(item)}
            />
            {conflict && (
              <p className="paper-check">
                <strong>Check before sending:</strong> {shortConflict(conflict)}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function shortConflict({ kind, decisionId, text }: Conflict): string {
  if (kind === "settled") return `${decisionId} settles this point: “${text}”`;
  if (kind === "changed") return `${decisionId} now says “${text}”`;
  if (kind === "reopened") return `${decisionId} no longer supports this line.`;
  return `This repeats ${decisionId}.`;
}

/** Small, so that the trail is there without getting in the way of reading. */
function Marks({ ids, origin }: { ids: readonly string[]; origin: string | null }) {
  const marks = [...ids, ...(origin ? [origin] : [])];
  if (!marks.length) return null;
  return (
    <span className="paper-marks">
      [<IdList ids={marks} />]
    </span>
  );
}

function Decisions({ result, state }: { result: AnalysisResponse; state: DecisionState }) {
  const used = new Set(state.decisions.flatMap((d) => d.basis.map((b) => b.replyId)));
  const others = topicsOf(result)
    .flatMap((topic) => repliesTo(topic.id, state.replies))
    .filter((reply) => !used.has(reply.id));
  return (
    <section className="paper-sources">
      <h2>Decisions recorded after the request</h2>
      {state.decisions.map((decision) => {
        const changed = changedReplies(decision, state.replies);
        return (
          <div key={decision.id} className="paper-entry">
            <p>
              <strong>
                {decision.id}: {OUTCOMES[decision.outcome].title}
              </strong>{" "}
              <Marks ids={decision.requirementIds} origin={null} />
            </p>
            {decision.text && (
              <p>
                {decision.reopenedFrom &&
                  `Reopened, was ${OUTCOMES[decision.reopenedFrom].title.toLowerCase()}. Earlier wording: `}
                {decisionLine(decision)}
              </p>
            )}
            <p className="paper-meta">{decisionOrigin(decision, "the preparer")}.</p>
            {decision.basis.map((basis) => (
              <blockquote key={basis.replyId}>
                {basis.text}
                <cite>
                  {replyTitle({ id: basis.replyId, sample: basis.sample })}
                  {!basis.sample && ", as entered by the preparer"}
                </cite>
              </blockquote>
            ))}
            {changed.length > 0 && (
              <p className="paper-check">
                <strong>Check before sending:</strong> the text of {changed.join(", ")} was changed
                after this was recorded.
              </p>
            )}
          </div>
        );
      })}
      {others.map((reply) => (
        <div key={reply.id} className="paper-entry">
          <p>
            <strong>Reply without a decision</strong>
          </p>
          <blockquote>
            {reply.text}
            <cite>
              {replyTitle(reply)}
              {!reply.sample && ", as entered by the preparer"}
            </cite>
          </blockquote>
        </div>
      ))}
    </section>
  );
}

/** What each ID in the document stands for, with the client's words. */
function Sources({ result }: { result: AnalysisResponse }) {
  return (
    <section className="paper-sources">
      <h2>Sources in the original request</h2>
      <p className="paper-meta">
        The AI findings behind the IDs, unchanged. Quotes are exact, but the readings can be wrong.
      </p>
      <dl>
        {result.requirements.map((record) => (
          <div key={record.id} className="paper-entry">
            <dt>
              <strong>{record.id}</strong> {STATUS_LABELS[record.status].toLowerCase()}
            </dt>
            <dd>
              {record.claim}
              {record.status === "missing" ? (
                <span className="paper-marks"> Not mentioned in the request.</span>
              ) : (
                record.evidence.map((e, index) => <blockquote key={index}>{e.quote}</blockquote>)
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
