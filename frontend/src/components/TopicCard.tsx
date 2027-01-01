import { useEffect, useRef, useState } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import {
  availableIds,
  changedReplies,
  type Decision,
  type DecisionAction,
  type DecisionState,
  decisionFor,
  decisionOrigin,
  draftOf,
  isSettled,
  newDraft,
  OUTCOMES,
  questionOf,
  replyTitle,
  type Topic,
  TOPIC_STATES,
  type TopicState,
  topicState,
  usedBy,
} from "../lib/decisions";
import { type Origin, withLabel } from "../lib/origin";
import { type Requirement, STATUS_LABELS } from "../lib/requirements";
import { isBlank } from "../lib/text";
import { destination } from "../lib/workingCopy";
import { CopyButton } from "./CopyButton";
import { DecisionForm } from "./DecisionForm";
import { GrowingTextarea } from "./GrowingTextarea";
import { Icon, type IconName } from "./Icon";

export const topicElementId = (id: string) => `topic-${id}`;
export const decisionElementId = (id: string) => `decision-${id}`;

interface Props {
  topic: Topic;
  state: DecisionState;
  result: AnalysisResponse;
  origin: Origin;
  dispatch: (action: DecisionAction) => void;
  onOpenRequirement: (id: string) => void;
  /** A made-up reply to this question, only for the saved example. */
  sampleReply: string | undefined;
}

const TOPIC_ICONS: Record<TopicState, IconName> = {
  unanswered: "question",
  answered: "reply",
  incomplete: "reply",
  reopened: "reset",
  partly: "half",
  conditional: "branch",
  decided: "check",
};

/** Icon and words together, so that the state never depends on colour. */
export function TopicStateLabel({ topic, state }: { topic: Topic; state: DecisionState }) {
  const id = topicState(topic, state);
  return (
    <span className={`topic-status ${id}`}>
      <Icon name={TOPIC_ICONS[id]} />
      <span>{TOPIC_STATES[id]}</span>
    </span>
  );
}

/** One question, or one open item without a question, with its replies and decisions. */
export function TopicCard(props: Props) {
  const { topic, state, result, dispatch, onOpenRequirement, sampleReply } = props;
  const isSaved = props.origin.source !== "live";
  const [editing, setEditing] = useState(false);
  const card = useRef<HTMLLIElement>(null);
  const { id, question, requirements } = topic;
  const { text, origin } = questionOf(topic, state.wording);
  const hasText = !isBlank(text);
  const replies = state.replies.filter((r) => r.topicId === id);
  const decisions = state.decisions.filter((d) =>
    d.requirementIds.some((rid) => requirements.some((r) => r.id === rid)),
  );
  const draft = state.drafts[id];
  const canDecide = availableIds(topic, state.decisions, null).length > 0;
  const lastReply = useRef(replies.length);

  // Moves to a reply box that was just added, but not when the tab opens.
  useEffect(() => {
    if (replies.length > lastReply.current) {
      const boxes = card.current?.querySelectorAll<HTMLElement>(".reply textarea") ?? [];
      boxes[boxes.length - 1]?.focus();
    }
    lastReply.current = replies.length;
  }, [replies.length]);

  function focusCard() {
    setTimeout(() => card.current?.focus()); // The control that was used is gone by then.
  }

  return (
    <li
      ref={card}
      id={topicElementId(id)}
      className="question topic"
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
    >
      <h4 id={`${id}-title`}>
        {hasText ? text : question ? "This question is empty" : requirements[0]!.claim}
      </h4>
      {hasText && (
        <CopyButton
          className="button quiet"
          text={withLabel(props.origin, text)}
          label={isSaved ? "Copy with label" : "Copy"}
          description={`Copy question${isSaved ? " with its origin label" : ""}: ${text}`}
        />
      )}
      <p className="topic-state">
        <span>{id}</span>
        <TopicStateLabel topic={topic} state={state} />
        {origin && (
          <span className="origin">
            <Icon name="edit" />
            Question {origin} by you
          </span>
        )}
      </p>

      <div className="topic-body">
        {origin === "edited" && <p className="hint">Original AI question: {question!.question}</p>}
        {!hasText && (
          <p className="hint">
            {question
              ? "It is left out of the message to the client."
              : "The analysis suggested no question for this item."}
          </p>
        )}
        {editing && (
          <div className="field">
            <label htmlFor={`${id}-wording`}>Question to send</label>
            <GrowingTextarea
              id={`${id}-wording`}
              autoFocus
              value={text}
              onChange={(e) => dispatch({ type: "word", topicId: id, text: e.target.value })}
            />
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="link"
            aria-label={`${editing ? "Finish editing" : question ? "Edit" : "Write"} question ${id}`}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Done" : question || origin ? "Edit question" : "Write a question"}
          </button>
          {origin && (
            <button
              type="button"
              className="link"
              onClick={() => dispatch({ type: "word", topicId: id, text: null })}
            >
              {question ? "Restore the original question" : "Remove this question"}
            </button>
          )}
        </div>

        <p className="voice-label">What the analysis found</p>
        {requirements.length > 1 && (
          <p className="shared">
            One question covers these {requirements.length} items, so look at them together. They
            may conflict or simply belong together: BriefReady has not checked which.
          </p>
        )}
        <ul className="findings" aria-label="AI findings, unchanged">
          {requirements.map((record) => (
            <Finding
              key={record.id}
              record={record}
              decision={decisionFor(state.decisions, record.id)}
              onOpen={() => onOpenRequirement(record.id)}
            />
          ))}
        </ul>

        {replies.length > 0 && <p className="voice-label">What the client answered</p>}
        {replies.map((reply) => {
          const users = usedBy(reply.id, state.decisions);
          return (
            <div key={reply.id} className="reply field">
              <label htmlFor={reply.id}>{replyTitle(reply)}</label>
              <GrowingTextarea
                id={reply.id}
                value={reply.text}
                aria-describedby={`${reply.id}-hint`}
                placeholder="Paste the client's words here, unchanged."
                onChange={(e) => dispatch({ type: "edit-reply", id: reply.id, text: e.target.value })}
              />
              <p className="print-only" aria-hidden="true">
                {reply.text}
              </p>
              <p id={`${reply.id}-hint`} className="hint">
                {reply.sample
                  ? "Written by us for this example. No client ever said it."
                  : "Entered by you, not authenticated. It is not sent to Gemini."}
                {users.length > 0 && ` It cannot be removed while a decision is based on it: ${users.join(", ")}.`}
              </p>
              {users.length === 0 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    dispatch({ type: "remove-reply", id: reply.id });
                    focusCard();
                  }}
                >
                  Remove {reply.id}
                </button>
              )}
            </div>
          );
        })}

        {(decisions.length > 0 || draft) && <p className="voice-label">What you recorded</p>}
        {decisions.map(
          (decision) =>
            draft?.decisionId !== decision.id && (
              <DecisionCard
                key={decision.id}
                decision={decision}
                state={state}
                result={result}
                onEdit={() => dispatch({ type: "draft", topicId: id, draft: draftOf(decision, id, state.replies) })}
                isBusy={draft !== undefined}
                onReopen={() => dispatch({ type: "reopen", id: decision.id })}
                onDelete={() => {
                  const question = `Delete ${decision.id}? Its items become open again. To keep its wording, reopen it instead.`;
                  if (!window.confirm(question)) return;
                  dispatch({ type: "delete", id: decision.id });
                  focusCard();
                }}
              />
            ),
        )}

        {draft ? (
          <DecisionForm
            key={draft.decisionId ?? "new"}
            topic={topic}
            draft={draft}
            state={state}
            result={result}
            dispatch={dispatch}
            onDone={focusCard}
          />
        ) : (
          <div className="actions">
            <button
              type="button"
              className="button"
              aria-label={`Add a client reply to ${id}`}
              onClick={() => dispatch({ type: "add-reply", topicId: id })}
            >
              <Icon name="plus" /> Add a client reply
            </button>
            {sampleReply && !replies.some((r) => r.sample) && (
              <button
                type="button"
                className="button"
                aria-label={`Add the made-up sample reply to ${id}`}
                onClick={() => dispatch({ type: "add-reply", topicId: id, sample: sampleReply })}
              >
                <Icon name="plus" /> Add a made-up sample reply
              </button>
            )}
            {canDecide && (
              <button
                type="button"
                className="button"
                aria-label={`Record a decision for ${id}`}
                onClick={() =>
                  dispatch({ type: "draft", topicId: id, draft: newDraft(topic, state) })
                }
              >
                <Icon name="edit" /> Record a decision
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

interface FindingProps {
  record: Requirement;
  decision: Decision | undefined;
  onOpen: () => void;
}

function Finding({ record, decision, onOpen }: FindingProps) {
  return (
    <li>
      <button type="button" className="link" onClick={onOpen}>
        <strong>{record.id}</strong> {record.claim}
      </button>
      {record.status !== "missing" &&
        record.evidence.map((item, index) => (
          <p key={index}>
            <q>{item.quote}</q>
          </p>
        ))}
      <p className="hint">
        AI finding: {STATUS_LABELS[record.status].toLowerCase()}.{" "}
        {decision
          ? `Your record: ${OUTCOMES[decision.outcome].title.toLowerCase()} (${decision.id}).`
          : "Your record: none yet."}
      </p>
    </li>
  );
}

interface DecisionCardProps {
  decision: Decision;
  state: DecisionState;
  result: AnalysisResponse;
  /** Another form is open in this card. */
  isBusy: boolean;
  onEdit: () => void;
  onReopen: () => void;
  onDelete: () => void;
}

function DecisionCard(props: DecisionCardProps) {
  const { decision, state, result, isBusy, onEdit, onReopen, onDelete } = props;
  const { id, outcome, reopenedFrom, text, condition } = decision;
  const changed = changedReplies(decision, state.replies);
  return (
    <section
      id={decisionElementId(id)}
      className={isSettled(decision) ? "decision" : "decision open"}
      tabIndex={-1}
      aria-label={`Decision ${id}`}
    >
      <p>
        <strong>{OUTCOMES[outcome].title}</strong>{" "}
        <span className="hint">
          {id}, about {decision.requirementIds.join(", ")}
          {reopenedFrom && `. Reopened, was ${OUTCOMES[reopenedFrom].title.toLowerCase()}`}
        </span>
      </p>
      {text && (
        <p className="decision-text">
          {reopenedFrom && "Earlier wording: "}
          {text}
        </p>
      )}
      {condition && (
        <p>
          <strong>{reopenedFrom ? "Earlier condition:" : "Condition:"}</strong> {condition}
        </p>
      )}
      <p className="origin">{decisionOrigin(decision)}</p>
      {changed.length > 0 && (
        <p className="origin">
          <Icon name="warning" />
          {changed.join(", ")} was changed after this was recorded. Check it, then edit and save the
          decision.
        </p>
      )}
      <p className="hint">{destination(result, decision)}</p>
      <div className="actions">
        <button type="button" className="link" disabled={isBusy} onClick={onEdit}>
          {reopenedFrom ? `Decide ${id} again` : `Edit ${id}`}
        </button>
        {isSettled(decision) && (
          <button type="button" className="link" onClick={onReopen}>
            Reopen {id}
          </button>
        )}
        <button type="button" className="link" onClick={onDelete}>
          Delete {id}
        </button>
      </div>
    </section>
  );
}
