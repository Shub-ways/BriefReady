import type { AnalysisResponse } from "../contracts/generated";
import {
  changedReplies,
  type DecisionState,
  decisionLine,
  decisionOrigin,
  hasRecords,
  OUTCOMES,
  repliesTo,
  replyTitle,
  topicsOf,
} from "../lib/decisions";
import { DECISION_NOTE } from "../lib/exports";
import { STATUS_LABELS } from "../lib/requirements";

interface Props {
  result: AnalysisResponse;
  state: DecisionState;
  onOpenDecision: (id: string) => void;
}

/** Shows in the brief where each decision came from. It is read-only, so it always matches. */
export function DecisionLog({ result, state, onOpenDecision }: Props) {
  if (!hasRecords(state)) return null;
  const used = new Set(state.decisions.flatMap((d) => d.basis.map((b) => b.replyId)));
  const others = topicsOf(result)
    .flatMap((topic) => repliesTo(topic.id, state.replies))
    .filter((reply) => !used.has(reply.id));
  return (
    <section className="group decision-log" aria-labelledby="decision-log">
      <h3 id="decision-log">Decisions recorded after the request</h3>
      <p className="hint">{DECISION_NOTE}</p>
      <ul>
        {state.decisions.map((decision) => {
          const changed = changedReplies(decision, state.replies);
          return (
            <li key={decision.id}>
              <p>
                <button
                  type="button"
                  className="trace"
                  aria-label={`${decision.id}: open the decision`}
                  onClick={() => onOpenDecision(decision.id)}
                >
                  {decision.id}
                </button>{" "}
                <strong>{OUTCOMES[decision.outcome].title}</strong>
                {decision.reopenedFrom &&
                  `, reopened (was ${OUTCOMES[decision.reopenedFrom].title.toLowerCase()})`}
              </p>
              {decision.text && (
                <p>
                  {decision.reopenedFrom && "Earlier wording: "}
                  {decisionLine(decision)}
                </p>
              )}
              <p className="origin">{decisionOrigin(decision)}</p>
              {decision.requirementIds.map((id) => {
                const record = result.requirements.find((r) => r.id === id)!;
                return (
                  <p key={id} className="hint">
                    About {id}. AI finding, unchanged: {STATUS_LABELS[record.status].toLowerCase()}.{" "}
                    {record.claim}
                  </p>
                );
              })}
              {decision.basis.map((basis) => (
                <ReplyText key={basis.replyId} id={basis.replyId} text={basis.text} sample={basis.sample} />
              ))}
              {changed.length > 0 && (
                <p className="origin">
                  Check this decision: the text of {changed.join(", ")} was changed after it was
                  recorded.
                </p>
              )}
            </li>
          );
        })}
        {others.map((reply) => (
          <li key={reply.id}>
            <p>
              <strong>Reply without a decision</strong>
            </p>
            <ReplyText id={reply.id} text={reply.text} sample={reply.sample} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReplyText({ id, text, sample }: { id: string; text: string; sample: boolean }) {
  return (
    <figure className="reply-text">
      <figcaption>{sample ? replyTitle({ id, sample }) : `${id}, as entered by you`}</figcaption>
      <blockquote>{text}</blockquote>
    </figure>
  );
}
