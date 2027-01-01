import { type Dispatch, type ReactNode, useRef } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import { type Decision, decisionOrigin, type DecisionState } from "../lib/decisions";
import { emptySection, type ListedQuestion } from "../lib/exports";
import {
  type Conflict,
  conflictMessage,
  isChanged,
  nextKey,
  OPEN,
  provenance,
  type ShownLine,
  type WorkingAction,
  type WorkingItem,
} from "../lib/workingCopy";
import type { Origin } from "../lib/origin";
import { MAX_TITLE, type ProjectTitle } from "../lib/requirements";
import { CopyButton } from "./CopyButton";
import { GrowingTextarea } from "./GrowingTextarea";
import { Icon } from "./Icon";
import { PrintDocument } from "./PrintDocument";

export type SaveState = "unchanged" | "unsaved" | "downloaded" | "saved";

const SAVE_MESSAGES: Record<SaveState, string> = {
  unchanged: "Unchanged since it was generated.",
  unsaved: "You have changes that are not downloaded.",
  downloaded: "Your changes are in the downloaded file.",
  saved: "Your changes are in the project file.",
};

interface Props {
  name: "brief" | "checklist";
  documentTitle: string;
  intro: string;
  items: WorkingItem[];
  /** The lines without any edit: the generated ones and those of recorded decisions. */
  generated: WorkingItem[];
  /** What is left of `items` to show, with conflicts marked. */
  shown: ShownLine[];
  removed: number;
  decisions: readonly Decision[];
  questions: readonly ListedQuestion[];
  dispatch: Dispatch<WorkingAction>;
  groups: { id: string; title: string }[];
  /** The groups that accept new lines. The others are hidden while empty. */
  addTo: (groupId: string) => boolean;
  markdown: string;
  title: ProjectTitle;
  /** As typed, or null while the generated title is used. */
  ownTitle: string | null;
  onTitleChange: (title: string | null) => void;
  state: DecisionState;
  withSources: boolean;
  onSourcesChange: (withSources: boolean) => void;
  /** Whether the export differs from the generated one and from the last download. */
  saveState: SaveState;
  onDownload: () => void;
  result: AnalysisResponse;
  origin: Origin;
  onOpenRequirement: (id: string) => void;
  onOpenDecision: (id: string) => void;
  /** Shown at the end of the document. */
  appendix?: ReactNode;
  children?: ReactNode;
}

const lineId = (name: string, item: WorkingItem) => `${name}-line-${item.key}`;

/** Once the line is gone, focuses the next one, else the one before it, else what is left of its section. */
function focusNeighbourOf(line: HTMLElement) {
  const after: (Element | null | undefined)[] = [];
  const before: (Element | null | undefined)[] = [];
  for (const other of line.parentElement!.children) {
    const isAfter = line.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (other !== line) (isAfter ? after : before).push(other.querySelector(".remove"));
  }
  const places = [
    ...after,
    ...before.reverse(),
    line.closest(".group")?.querySelector(".add"),
    line.closest(".document")?.querySelector(".document-title"),
  ];
  setTimeout(() => {
    if (line.isConnected) return;
    places.find((place): place is HTMLElement => place instanceof HTMLElement && place.isConnected)?.focus();
  });
}

/** An editable list of generated lines, used for both the brief and the checklist. */
export function WorkingCopyView(props: Props) {
  const { name, items, generated, shown, removed, dispatch, addTo, markdown, result } = props;
  const changed = isChanged(items, generated);
  const conflicts = shown.filter((line) => line.conflict);
  const linesIn = (group: string) => shown.filter(({ item }) => item.group === group);
  const groups = props.groups.filter((g) => linesIn(g.id).length > 0 || addTo(g.id));

  function reset() {
    const kept = props.decisions.length ? " Recorded decisions stay." : "";
    if (window.confirm(`Discard your changes and restore the generated ${name}?${kept}`)) {
      dispatch({ type: "reset", items: generated });
    }
  }

  return (
    <div className="with-rail">
      <aside className="rail" aria-label={`About this ${name}`}>
        {props.children}
        <div className="rail-actions">
          <button
            type="button"
            className="button primary"
            onClick={props.onDownload}
          >
            <Icon name="download" /> Download .md
          </button>
          <CopyButton text={markdown} label={`Copy ${name}`} />
          <button type="button" className="button" onClick={() => window.print()}>
            <Icon name="print" /> Print or save as PDF
          </button>
          <button type="button" className="button" disabled={!changed} onClick={reset}>
            <Icon name="reset" /> Reset
          </button>
        </div>
        <label className="select">
          <span>In print and PDF</span>
          <select
            value={props.withSources ? "all" : "short"}
            onChange={(event) => props.onSourcesChange(event.target.value === "all")}
          >
            <option value="all">With sources and decisions</option>
            <option value="short">Document only</option>
          </select>
        </label>
        <p className={`save-state ${props.saveState}`} role="status">
          {SAVE_MESSAGES[props.saveState]}
          {removed > 0 && ` Generated lines removed: ${removed}.`}
        </p>
        {conflicts.length > 0 && (
          <div className="notice warning">
            <Icon name="warning" />
            <p>
              Lines that need your choice: {conflicts.length}.{" "}
              <button
                type="button"
                className="link"
                onClick={() => {
                  const line = document.getElementById(lineId(name, conflicts[0]!.item));
                  line?.focus({ preventScroll: true });
                  line?.scrollIntoView({ block: "center" });
                }}
              >
                Go to the first
              </button>
            </p>
          </div>
        )}
        <p className="hint">
          {props.intro} This is your working copy: select any line to edit it. Lines you edit or
          add are labelled and have not been checked against the request. Nothing is saved
          by itself, so save the project before you leave this page.
        </p>
        {name === "brief" && (
          <nav className="outline" aria-label="Sections of the brief">
            <ul>
              {groups.map((group) => (
                <li key={group.id}>
                  <button
                    type="button"
                    onClick={() => {
                      const title = document.getElementById(`${name}-${group.id}`);
                      title?.focus({ preventScroll: true });
                      title?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {group.title} <span>{linesIn(group.id).length}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>

      <article className="card document" aria-label={props.documentTitle}>
        <header>
          <p className="document-kind">{props.documentTitle}</p>
          <GrowingTextarea
            className="document-title"
            aria-label="Project title"
            value={props.ownTitle ?? props.title.text}
            maxLength={MAX_TITLE}
            placeholder={props.title.text}
            onChange={(event) => props.onTitleChange(event.target.value)}
          />
          <p className="line-meta">
            {props.title.isOwn ? (
              <span className="origin">
                <Icon name="edit" /> Title written by you
              </span>
            ) : (
              <span>{props.title.source}</span>
            )}
            {props.ownTitle !== null && (
              <button type="button" className="link" onClick={() => props.onTitleChange(null)}>
                Restore the generated title
              </button>
            )}
          </p>
        </header>
        {groups.map((group) => {
          const lines = linesIn(group.id);
          return (
            <section key={group.id} className="group" aria-labelledby={`${name}-${group.id}`}>
              <h3 id={`${name}-${group.id}`} tabIndex={-1}>
                {group.title}
              </h3>
              {lines.length > 0 && (
                <ul className="lines">
                  {lines.map(({ item, conflict }) => (
                    <Line
                      key={item.key}
                      id={lineId(name, item)}
                      item={item}
                      conflict={conflict}
                      decision={props.decisions.find((d) => d.id === item.decisionId)}
                      groupTitle={group.title}
                      checkable={name === "checklist"}
                      newKey={nextKey(items)}
                      dispatch={dispatch}
                      onOpenRequirement={props.onOpenRequirement}
                      onOpenDecision={props.onOpenDecision}
                    />
                  ))}
                </ul>
              )}
              {!lines.length && name === "brief" && (
                <p className="empty">{emptySection(group.id, result, props.decisions)}</p>
              )}
              {addTo(group.id) && (
                <button
                  type="button"
                  className="button quiet add"
                  aria-label={`Add a line to ${group.title}`}
                  onClick={() => {
                    dispatch({ type: "add", key: nextKey(items), group: group.id });
                  }}
                >
                  <Icon name="plus" /> Add a line
                </button>
              )}
            </section>
          );
        })}
        {props.appendix}
      </article>
      <PrintDocument
        kind={name}
        title={props.title}
        result={result}
        origin={props.origin}
        lines={shown}
        state={props.state}
        questions={name === "brief" ? props.questions : []}
        removed={removed}
        withSources={props.withSources}
      />
    </div>
  );
}

interface LineProps {
  id: string;
  item: WorkingItem;
  conflict: Conflict | null;
  /** The recorded decision this line comes from. */
  decision: Decision | undefined;
  groupTitle: string;
  checkable: boolean;
  /** For a line that becomes the user's own. */
  newKey: string;
  dispatch: Dispatch<WorkingAction>;
  onOpenRequirement: (id: string) => void;
  onOpenDecision: (id: string) => void;
}

function Line(props: LineProps) {
  const { id, item, conflict, decision, groupTitle, checkable, dispatch, onOpenRequirement } = props;
  const { key, text, original, requirementIds } = item;
  const origin = provenance(item);
  const name = original ?? (text || "new line");
  const line = useRef<HTMLLIElement>(null);

  function takeAway(action: WorkingAction) {
    focusNeighbourOf(line.current!);
    dispatch(action);
  }

  return (
    <li ref={line} id={id} tabIndex={-1} className={["line", item.done && "done", !text.trim() && "blank"].filter(Boolean).join(" ")}>
      {checkable && (
        <label className="tick">
          <input
            type="checkbox"
            checked={item.done}
            aria-label={`Done: ${name}`}
            onChange={() => dispatch({ type: "toggle", key })}
          />
        </label>
      )}
      <div className="line-body">
        <GrowingTextarea
          value={text}
          autoFocus={original === null && text === ""}
          aria-label={`${groupTitle}: ${name}`}
          placeholder="Write a line. Empty lines are left out of the export."
          onChange={(event) => dispatch({ type: "edit", key, text: event.target.value })}
        />
        {requirementIds.length > 0 && (
          <p className="traces">
            {requirementIds.map((rid) => (
              <button
                key={rid}
                type="button"
                className="trace"
                aria-label={`${rid}: show the requirement and its evidence`}
                onClick={() => onOpenRequirement(rid)}
              >
                {rid}
              </button>
            ))}
          </p>
        )}
        {decision && (
          <p className="line-meta">
            <button
              type="button"
              className="trace"
              aria-label={`${decision.id}: open the decision`}
              onClick={() => props.onOpenDecision(decision.id)}
            >
              {decision.id}
            </button>
            <span className="origin">{decisionOrigin(decision)}</span>
          </p>
        )}
        <p className="line-meta">
          {origin && (
            <span className="origin">
              <Icon name="edit" />
              {origin === "added" ? "Added by you" : "Edited by you"}, not verified
            </span>
          )}
          {origin === "edited" && original !== null && !conflict && (
            <button
              type="button"
              className="link"
              onClick={() => dispatch({ type: "edit", key, text: original })}
            >
              Restore “{original}”
            </button>
          )}
        </p>
        {conflict && (
          <ConflictNote
            conflict={conflict}
            onKeep={() => {
              const own = { key: props.newKey, group: checkable ? "added" : OPEN };
              dispatch({ type: "accept", key, conflict, own });
            }}
            onAdopt={(line) => dispatch({ type: "adopt", key, line })}
            onRemove={() =>
              // An open item that is settled is only hidden, so that reopening brings it back.
              conflict.kind === "settled" && original !== null
                ? takeAway({ type: "edit", key, text: original })
                : takeAway({ type: "remove", key })
            }
          />
        )}
      </div>
      <button
        type="button"
        className="button quiet remove"
        aria-label={`Remove: ${name}`}
        // Holding Enter must not remove the next line too.
        onKeyDown={(event) => event.repeat && event.key === "Enter" && event.preventDefault()}
        onClick={() => takeAway({ type: "remove", key })}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

interface ConflictNoteProps {
  conflict: Conflict;
  onKeep: () => void;
  onAdopt: (line: WorkingItem) => void;
  onRemove: () => void;
}

function ConflictNote({ conflict, onKeep, onAdopt, onRemove }: ConflictNoteProps) {
  const { kind } = conflict;
  return (
    <div className="conflict">
      <p>
        <Icon name="warning" /> {conflictMessage(conflict)}
      </p>
      <div className="actions">
        {kind === "changed" ? (
          <button type="button" className="button" onClick={() => onAdopt(conflict.line)}>
            Use the decision&rsquo;s text
          </button>
        ) : (
          <button type="button" className="button" onClick={onRemove}>
            {kind === "settled" ? "Use the decision instead" : "Remove this line"}
          </button>
        )}
        <button type="button" className="button" onClick={onKeep}>
          {kind === "changed"
            ? "Keep my wording"
            : kind === "reopened"
              ? "Keep it as my own line"
              : "Keep both"}
        </button>
      </div>
    </div>
  );
}
