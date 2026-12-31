import { useEffect, useMemo, useRef } from "react";
import type { Requirement } from "../lib/requirements";
import { type Citation, segmentText } from "../lib/text";

export interface Selection {
  requirement: Requirement;
  index: number;
}

export const citationKey = (requirementId: string, index: number) => `${requirementId}:${index}`;

interface Props {
  text: string;
  requirements: readonly Requirement[];
  selection: Selection | null;
  onReturn: (requirementId: string) => void;
}

/** The text exactly as analyzed. React renders it as plain text, never as HTML. */
export function SourcePanel({ text, requirements, selection, onReturn }: Props) {
  const segments = useMemo(() => {
    const citations: Citation[] = requirements.flatMap((record) =>
      record.status === "missing"
        ? []
        : record.evidence.map((evidence, index) => ({
            key: citationKey(record.id, index),
            evidence,
          })),
    );
    return segmentText(text, citations);
  }, [text, requirements]);

  const selectedKey = selection && citationKey(selection.requirement.id, selection.index);
  const first = selectedKey ? segments.findIndex((s) => s.keys.includes(selectedKey)) : -1;
  const highlight = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!selection) return;
    // Beside the list on wide screens; below it on narrow ones, where centering helps.
    const wide = window.matchMedia("(min-width: 900px)").matches;
    highlight.current?.scrollIntoView({ block: wide ? "nearest" : "center" });
  }, [selection]);

  return (
    <section className="card source" aria-labelledby="source-title">
      <h3 id="source-title">Original request</h3>
      <div className="source-status" role="status">
        {selection ? (
          <p>
            Highlighted: evidence for <strong>{selection.requirement.id}</strong>,{" "}
            {selection.requirement.claim}
          </p>
        ) : (
          <p>Choose a quote to see it here in context.</p>
        )}
      </div>
      {selection && (
        <button
          type="button"
          className="button quiet"
          onClick={() => onReturn(selection.requirement.id)}
        >
          Back to {selection.requirement.id}
        </button>
      )}
      <div className="source-text" tabIndex={0} role="group" aria-label="Original request text">
        {segments.map((segment, index) => {
          if (selectedKey && segment.keys.includes(selectedKey)) {
            return (
              <mark key={index} ref={index === first ? highlight : undefined}>
                {segment.text}
              </mark>
            );
          }
          return segment.keys.length ? (
            <span key={index} className="cited">
              {segment.text}
            </span>
          ) : (
            segment.text
          );
        })}
      </div>
      <p className="hint">
        <span className="cited">Underlined</span> text is quoted by at least one item. This is
        only a reading aid: BriefReady cannot detect omissions, and underlined text can still be
        misread. Compare the whole request with the results yourself.
      </p>
    </section>
  );
}
