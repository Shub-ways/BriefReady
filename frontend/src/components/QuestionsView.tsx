import { useState } from "react";
import type { AnalysisResponse, Priority } from "../contracts/generated";
import {
  type DecisionAction,
  type DecisionState,
  isOpen,
  openQuestions,
  questionOf,
  settledIds,
  type Topic,
  topicsOf,
} from "../lib/decisions";
import {
  clientMessage,
  historyLine,
  downloadMarkdown,
  NOTHING_OPEN,
  openQuestionsMarkdown,
  REVIEW_NOTE,
} from "../lib/exports";
import { SAMPLE_REPLIES } from "../lib/example";
import { exportName, type Origin, withLabel } from "../lib/origin";
import { PRIORITIES } from "../lib/requirements";
import { CopyButton } from "./CopyButton";
import { IdList } from "./IdList";
import { Icon } from "./Icon";
import { TopicCard, topicElementId, TopicStateLabel } from "./TopicCard";

interface Props {
  result: AnalysisResponse;
  origin: Origin;
  state: DecisionState;
  dispatch: (action: DecisionAction) => void;
  onOpenRequirement: (id: string) => void;
  onDownloadRecord: () => void;
}

export function QuestionsView(props: Props) {
  const { result, origin, state, dispatch, onOpenRequirement, onDownloadRecord } = props;
  const [withQuotes, setWithQuotes] = useState(false);
  const topics = topicsOf(result);
  const settled = settledIds(state.decisions);
  const open = result.requirements.filter((r) => isOpen(r) && !settled.has(r.id));
  const message = withLabel(origin, clientMessage(openQuestions(topics, state), withQuotes));

  const card = (topic: Topic) => (
    <TopicCard
      key={topic.id}
      topic={topic}
      state={state}
      result={result}
      origin={origin}
      dispatch={dispatch}
      onOpenRequirement={onOpenRequirement}
      sampleReply={origin.isExample ? SAMPLE_REPLIES[topic.id] : undefined}
    />
  );
  function goTo(topicId: string) {
    const element = document.getElementById(topicElementId(topicId));
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "start" });
  }
  const inPriority = (priority: Priority) =>
    topics.filter((topic) => topic.question?.priority === priority);
  const priorities = (Object.keys(PRIORITIES) as Priority[]).filter((p) => inPriority(p).length);
  const unasked = topics.filter((topic) => !topic.question);

  return (
    <div className="decide">
      <nav className="rail question-index" aria-label="All questions">
        <p role="status">
          {open.length ? (
            <>
              <strong>Still to decide:</strong> <IdList ids={open.map((r) => r.id)} />
            </>
          ) : topics.length ? (
            NOTHING_OPEN
          ) : (
            "The analysis found no open items."
          )}
        </p>
        <ul>
          {topics.map((topic) => {
            const { text } = questionOf(topic, state.wording);
            return (
              <li key={topic.id}>
                <button type="button" onClick={() => goTo(topic.id)}>
                  <span className="index-text">{text.trim() || topic.requirements[0]!.claim}</span>
                  <TopicStateLabel topic={topic} state={state} />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="questions">
        <p className="print-only">{REVIEW_NOTE}</p>
        {!result.questions.length && (
          <p className="card empty">
            The analysis suggested no questions. Check the unclear and missing items yourself before
            relying on that.
          </p>
        )}
        {priorities.map((priority) => {
          const { title, hint } = PRIORITIES[priority];
          return (
            <section key={priority} className="group" aria-labelledby={`priority-${priority}`}>
              <div className="group-header">
                <h3 id={`priority-${priority}`}>
                  {priority}: {title}
                </h3>
                <p className="hint">{hint}</p>
              </div>
              <ol className="card records">{inPriority(priority).map(card)}</ol>
            </section>
          );
        })}
        {unasked.length > 0 && (
          <section className="group" aria-labelledby="unasked">
            <div className="group-header">
              <h3 id="unasked">Open items without a question</h3>
              <p className="hint">You can still write a question or record a decision.</p>
            </div>
            <ol className="card records">{unasked.map(card)}</ol>
          </section>
        )}
        {state.history.length > 0 && (
          <details className="history">
            <summary>History of decisions ({state.history.length})</summary>
            <ol>
              {state.history.map((entry, index) => (
                <li key={index}>{historyLine(entry)}</li>
              ))}
            </ol>
          </details>
        )}
      </div>
      <aside className="rail message-rail" aria-label="Message and records">
        {message && (
          <>
            <div className="message">
              <p id="message-title">
                <strong>Message to the client</strong>
              </p>
              <div
                className="message-text"
                role="group"
                aria-labelledby="message-title"
                tabIndex={0}
              >
                {message}
              </div>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={withQuotes}
                  onChange={(event) => setWithQuotes(event.target.checked)}
                />
                <span>Quote the client&rsquo;s own words</span>
              </label>
            </div>
            <div className="rail-actions">
              <CopyButton
                className="button primary"
                text={message}
                label={settled.size ? "Copy open questions" : "Copy all questions"}
              />
            </div>
            <p className="hint">
              This is exactly what is copied: plain text without item numbers, priorities or settled
              questions.
            </p>
          </>
        )}
        <div className="rail-actions">
          <button
            type="button"
            className="button"
            onClick={() =>
              downloadMarkdown(
                exportName(origin, "open-questions.md"),
                openQuestionsMarkdown(result, state, origin),
              )
            }
          >
            <Icon name="download" /> Open questions .md
          </button>
          <button type="button" className="button" onClick={onDownloadRecord}>
            <Icon name="download" /> Decision record .md
          </button>
        </div>
        <p className="hint">
          Replies and decisions are your own record. They never change the AI findings, and they do
          not show that the client approved anything. They are gone when you leave the page, unless
          you save the project.
        </p>
      </aside>
    </div>
  );
}
