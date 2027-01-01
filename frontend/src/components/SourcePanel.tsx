import { useEffect, useMemo, useRef } from "react";
import type { Requirement } from "../lib/requirements";
import { type Citation, segmentText } from "../lib/text";
import { Icon } from "./Icon";
import { ReviewMark } from "./RequirementsView";

export interface Selection {
  requirement: Requirement;
  index: number;
}

const citationKey = (requirementId: string, index: number) => `${requirementId}:${index}`;
const keyOf = (s: Selection) => citationKey(s.requirement.id, s.index);

/** One entry per quote, in the order of the given records. */
export const quotesOf = (requirements: readonly Requirement[]): Selection[] =>
  requirements.flatMap((requirement) =>
    requirement.status === "missing"
      ? []
      : requirement.evidence.map((_, index) => ({ requirement, index })),
  );

interface Props {
  text: string;
  requirements: readonly Requirement[];
  /** The quotes that Previous and Next step through, in the order of the list. */
  stops: Selection[];
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  onReturn: (requirementId: string) => void;
  reviewed: ReadonlySet<string>;
  onToggleReviewed: (id: string) => void;
  /** Only matters on narrow screens, where the panel is a sheet at the bottom. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The text exactly as analyzed. React renders it as plain text, never as HTML. */
export function SourcePanel(props: Props) {
  const { text, requirements, stops, selection, onSelect, onReturn, open, onOpenChange } = props;
  const all = useMemo(
    () => new Map(quotesOf(requirements).map((quote) => [keyOf(quote), quote])),
    [requirements],
  );
  const segments = useMemo(() => {
    const citations = [...all].map(([key, { requirement, index }]): Citation => {
      if (requirement.status === "missing") throw new Error("a missing item has no quotes");
      return { key, evidence: requirement.evidence[index]! };
    });
    return segmentText(text, citations);
  }, [text, all]);

  const selectedKey = selection && keyOf(selection);
  const first = selectedKey ? segments.findIndex((s) => s.keys.includes(selectedKey)) : -1;
  const highlight = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Scrolls only the text box. scrollIntoView would move the page away from the list.
    const mark = highlight.current;
    const box = mark?.closest(".source-text");
    if (!mark || !box) return;
    const offset = mark.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop += offset - box.clientHeight / 3;
    // On a low screen the sheet scrolls too, and the quote can be below its edge.
    const sheet = box.parentElement!;
    const hidden = mark.getBoundingClientRect().bottom - sheet.getBoundingClientRect().bottom;
    if (hidden > 0) sheet.scrollTop += hidden + 12;
  }, [selection, open]);

  const position = stops.findIndex((stop) => keyOf(stop) === selectedKey);
  function step(by: 1 | -1) {
    const from = position < 0 && by < 0 ? 0 : position;
    onSelect(stops[(from + by + stops.length) % stops.length]!);
  }

  /** Text quoted by several items goes through them, one per click. */
  function selectNext(keys: string[]) {
    const next = keys[(selectedKey ? keys.indexOf(selectedKey) + 1 : 0) % keys.length]!;
    onSelect(all.get(next)!);
  }

  // Also from the list, where the focus stays after choosing a quote.
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const isInside = toggle.current?.closest("section")?.contains(document.activeElement);
      onOpenChange(false);
      if (isInside) toggle.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onOpenChange]);

  return (
    <section
      className={open ? "card source open" : "card source"}
      aria-labelledby="source-title"
    >
      <div className="source-header">
        <h3 id="source-title">Original request</h3>
        <button
          type="button"
          ref={toggle}
          className="button sheet-toggle"
          aria-expanded={open}
          aria-controls="source-body"
          onClick={() => onOpenChange(!open)}
        >
          {open ? "Close" : "Open"}
          <span className="visually-hidden"> the original request</span>
        </button>
        {stops.length > 0 && (
          <div className="stepper" role="group" aria-label="Go through the quotes">
            <button type="button" aria-label="Previous quote" onClick={() => step(-1)}>
              <Icon name="previous" />
            </button>
            <span>{position < 0 ? `${stops.length} quotes` : `${position + 1} of ${stops.length}`}</span>
            <button type="button" aria-label="Next quote" onClick={() => step(1)}>
              <Icon name="next" />
            </button>
          </div>
        )}
      </div>
      <div id="source-body" className="source-body">
        <div className="source-status" role="status">
          {selection ? (
            <p>
              Highlighted: evidence for <strong>{selection.requirement.id}</strong>,{" "}
              {selection.requirement.claim}
            </p>
          ) : (
            <p>
              Choose a quote to see it here in context, or choose underlined text to find its item.
            </p>
          )}
        </div>
        {selection && (
          <div className="source-actions">
            <button
              type="button"
              className="button"
              onClick={() => onReturn(selection.requirement.id)}
            >
              Back to {selection.requirement.id}
            </button>
            <ReviewMark
              id={selection.requirement.id}
              checked={props.reviewed.has(selection.requirement.id)}
              onToggle={() => props.onToggleReviewed(selection.requirement.id)}
            />
          </div>
        )}
        <div className="source-text" tabIndex={0} role="group" aria-label="Original request text">
          {segments.map((segment, index) => {
            const { keys } = segment;
            if (!keys.length) return segment.text;
            const selected = selectedKey !== null && keys.includes(selectedKey);
            return (
              // Not a button element, because those cannot wrap across lines.
              <span
                key={index}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                className="cited"
                onClick={() => selectNext(keys)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  selectNext(keys);
                }}
              >
                {selected ? (
                  <mark ref={index === first ? highlight : undefined}>{segment.text}</mark>
                ) : (
                  segment.text
                )}
              </span>
            );
          })}
        </div>
        <p className="hint">
          <span className="cited">Underlined</span> text is quoted by at least one item. This is
          only a reading aid: BriefReady cannot detect omissions, and underlined text can still be
          misread. Compare the whole request with the results yourself.
        </p>
      </div>
    </section>
  );
}
