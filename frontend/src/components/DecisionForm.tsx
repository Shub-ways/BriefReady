import { useEffect, useRef, useState } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import {
  availableIds,
  type Decision,
  type DecisionAction,
  type DecisionState,
  type Draft,
  type DraftField,
  draftErrors,
  type Outcome,
  OUTCOMES,
  repliesTo,
  type Topic,
} from "../lib/decisions";
import { destination } from "../lib/workingCopy";
import { GrowingTextarea } from "./GrowingTextarea";

interface Props {
  topic: Topic;
  draft: Draft;
  state: DecisionState;
  result: AnalysisResponse;
  dispatch: (action: DecisionAction) => void;
  onDone: () => void;
}

export function DecisionForm({ topic, draft, state, result, dispatch, onDone }: Props) {
  const [attempted, setAttempted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const errors = attempted ? draftErrors(draft) : {};
  const items = availableIds(topic, state.decisions, draft.decisionId);
  const replies = state.replies.filter(
    (r) => repliesTo(topic.id, state.replies).includes(r) || draft.replyIds.includes(r.id),
  );
  const change = (next: Partial<Draft>) =>
    dispatch({ type: "draft", topicId: topic.id, draft: { ...draft, ...next } });
  const toggle = (ids: string[], id: string) =>
    ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
  const name = (field: string) => `${topic.id}-${field}`;

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }, []);

  function save(event: { preventDefault: () => void }) {
    event.preventDefault();
    const [first] = Object.keys(draftErrors(draft)) as DraftField[];
    if (first) {
      setAttempted(true);
      form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    dispatch({ type: "record", topicId: topic.id });
    onDone();
  }

  const error = (field: DraftField) => (
    <p id={name(`${field}-error`)} className="field-error" role="alert">
      {errors[field]}
    </p>
  );

  return (
    <form
      ref={form}
      className="decision-form"
      aria-label={draft.decisionId ? `Edit ${draft.decisionId}` : `New decision for ${topic.id}`}
      onSubmit={save}
      noValidate
    >
      <fieldset aria-describedby={name("requirementIds-error")}>
        <legend>What does it settle?</legend>
        {items.map((id, index) => (
          <label key={id} className="choice">
            <input
              type="checkbox"
              data-field={index === 0 ? "requirementIds" : undefined}
              checked={draft.requirementIds.includes(id)}
              onChange={() => change({ requirementIds: toggle(draft.requirementIds, id) })}
            />
            <span>
              <strong>{id}</strong> {result.requirements.find((r) => r.id === id)?.claim}
            </span>
          </label>
        ))}
        {error("requirementIds")}
      </fieldset>

      {replies.length > 0 && (
        <fieldset>
          <legend>Which replies is it based on?</legend>
          {replies.map((reply) => (
            <label key={reply.id} className="choice">
              <input
                type="checkbox"
                checked={draft.replyIds.includes(reply.id)}
                onChange={() => change({ replyIds: toggle(draft.replyIds, reply.id) })}
              />
              <span>
                <strong>{reply.id}</strong>
                {reply.sample && " (made-up sample)"} <q>{reply.text}</q>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <fieldset aria-describedby={name("outcome-error")}>
        <legend>Outcome</legend>
        <div className="outcomes">
          {(Object.keys(OUTCOMES) as Outcome[]).map((outcome, index) => (
            <label key={outcome} className="choice">
              <input
                type="radio"
                name={name("outcome")}
                data-field={index === 0 ? "outcome" : undefined}
                checked={draft.outcome === outcome}
                onChange={() => change({ outcome })}
              />
              <span>
                <strong>{OUTCOMES[outcome].title}</strong> <small>{OUTCOMES[outcome].hint}</small>
              </span>
            </label>
          ))}
        </div>
        {error("outcome")}
      </fieldset>

      {draft.outcome === "conditional" && (
        <div className="field">
          <label htmlFor={name("condition")}>Condition</label>
          <GrowingTextarea
            id={name("condition")}
            data-field="condition"
            value={draft.condition}
            aria-invalid={errors.condition !== undefined}
            aria-describedby={name("condition-error")}
            placeholder="For example: if the total stays under the budget"
            onChange={(event) => change({ condition: event.target.value })}
          />
          {error("condition")}
        </div>
      )}

      <div className="field">
        <label htmlFor={name("text")}>
          {draft.outcome === "unresolved"
            ? "What is still open? (optional)"
            : "Your reading: what was decided"}
        </label>
        <GrowingTextarea
          id={name("text")}
          data-field="text"
          value={draft.text}
          aria-invalid={errors.text !== undefined}
          aria-describedby={`${name("text-hint")} ${name("text-error")}`}
          onChange={(event) => change({ text: event.target.value })}
        />
        <p id={name("text-hint")} className="hint">
          Write it in your own words. This is your interpretation, kept apart from the reply.
        </p>
        {error("text")}
      </div>

      {draft.outcome && (
        <p className="hint" role="status">
          {destination(result, asDecision(draft, draft.outcome))}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button primary">
          {draft.decisionId ? "Save changes" : "Record decision"}
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            dispatch({ type: "draft", topicId: topic.id, draft: null });
            onDone();
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

const asDecision = (draft: Draft, outcome: Outcome): Decision => ({
  id: "",
  requirementIds: draft.requirementIds,
  outcome,
  text: draft.text,
  condition: draft.condition,
  basis: [],
  reopenedFrom: null,
});
