import { type Dispatch, type ReactNode, useLayoutEffect, useRef } from "react";
import type { AnalysisResponse } from "../contracts/generated";
import { downloadMarkdown, REVIEW_NOTE } from "../lib/exports";
import {
  isChanged,
  provenance,
  type WorkingAction,
  type WorkingItem,
} from "../lib/workingCopy";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

export type SaveState = "unchanged" | "unsaved" | "downloaded";

const SAVE_MESSAGES: Record<SaveState, string> = {
  unchanged: "Unchanged since it was generated.",
  unsaved: "You have changes that are not downloaded.",
  downloaded: "Your changes are in the downloaded file.",
};

interface Props {
  name: "brief" | "checklist";
  documentTitle: string;
  intro: string;
  items: WorkingItem[];
  generated: WorkingItem[];
  dispatch: Dispatch<WorkingAction>;
  groups: { id: string; title: string }[];
  /** The groups that accept new lines. The others are hidden while empty. */
  addTo: (groupId: string) => boolean;
  markdown: string;
  /** Whether the export differs from the generated one and from the last download. */
  saveState: SaveState;
  onDownloaded: () => void;
  result: AnalysisResponse;
  onOpenRequirement: (id: string) => void;
  children?: ReactNode;
}

/** Outlives the view, which is recreated on each tab switch, so keys never repeat. */
let addedLines = 0;

/** An editable list of generated lines, used for both the brief and the checklist. */
export function WorkingCopyView(props: Props) {
  const { name, items, generated, dispatch, addTo, markdown, result } = props;
  const changed = isChanged(items, generated);
  const removed = generated.filter((g) => !items.some((i) => i.key === g.key)).length;
  const linesIn = (group: string) => items.filter((item) => item.group === group);
  const groups = props.groups.filter((g) => linesIn(g.id).length > 0 || addTo(g.id));

  function reset() {
    if (window.confirm(`Discard your changes and restore the generated ${name}?`)) {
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
            onClick={() => {
              downloadMarkdown(`briefready-${name}.md`, markdown);
              props.onDownloaded();
            }}
          >
            <Icon name="download" /> Download .md
          </button>
          <CopyButton text={markdown} label={`Copy ${name}`} />
          <button type="button" className="button" onClick={() => window.print()}>
            <Icon name="print" /> Print
          </button>
          <button type="button" className="button" disabled={!changed} onClick={reset}>
            <Icon name="reset" /> Reset
          </button>
        </div>
        <p className={`save-state ${props.saveState}`} role="status">
          {SAVE_MESSAGES[props.saveState]}
          {removed > 0 && ` Generated lines removed: ${removed}.`}
        </p>
        <p className="hint">
          {props.intro} This is your working copy: select any line to edit it. Lines you edit or
          add are labelled and have not been checked against the request. Nothing is saved, so
          download it before you leave this page.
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
          <p className="document-title">{props.documentTitle}</p>
          {result.state === "partial" && (
            <p className="print-only">
              Partial analysis. {result.issues.map((issue) => issue.message).join(" ")}
            </p>
          )}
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
                  {lines.map((item) => (
                    <Line
                      key={item.key}
                      item={item}
                      groupTitle={group.title}
                      checkable={name === "checklist"}
                      dispatch={dispatch}
                      onOpenRequirement={props.onOpenRequirement}
                    />
                  ))}
                </ul>
              )}
              {!lines.length && name === "brief" && <p className="empty">None identified.</p>}
              {addTo(group.id) && (
                <button
                  type="button"
                  className="button quiet add"
                  aria-label={`Add a line to ${group.title}`}
                  onClick={() => {
                    addedLines += 1;
                    dispatch({ type: "add", key: `added-${addedLines}`, group: group.id });
                  }}
                >
                  <Icon name="plus" /> Add a line
                </button>
              )}
            </section>
          );
        })}
        <footer className="print-only">
          {name === "brief" && result.questions.length > 0 && (
            <>
              <p className="document-title">Questions for the client</p>
              <ol>
                {result.questions.map((q) => (
                  <li key={q.id}>
                    {q.priority}: {q.question} ({q.requirement_ids.join(", ")})
                  </li>
                ))}
              </ol>
            </>
          )}
          {name === "checklist" && <p>{props.intro}</p>}
          <p>{REVIEW_NOTE}</p>
          {removed > 0 && <p>Generated lines the user removed: {removed}.</p>}
        </footer>
      </article>
    </div>
  );
}

interface LineProps {
  item: WorkingItem;
  groupTitle: string;
  checkable: boolean;
  dispatch: Dispatch<WorkingAction>;
  onOpenRequirement: (id: string) => void;
}

const growsByItself = () => globalThis.CSS?.supports?.("field-sizing", "content") ?? false;

function Line({ item, groupTitle, checkable, dispatch, onOpenRequirement }: LineProps) {
  const { key, text, original, requirementIds } = item;
  const origin = provenance(item);
  const name = original ?? (text || "new line");
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (growsByItself() || !box.current) return;
    box.current.style.height = "auto";
    box.current.style.height = `${box.current.scrollHeight + 2}px`;
  }, [text]);

  return (
    <li className={["line", item.done && "done", !text.trim() && "blank"].filter(Boolean).join(" ")}>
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
        <textarea
          ref={box}
          rows={1}
          value={text}
          autoFocus={original === null && text === ""}
          aria-label={`${groupTitle}: ${name}`}
          placeholder="Write a line. Empty lines are left out of the export."
          onChange={(event) => dispatch({ type: "edit", key, text: event.target.value })}
        />
        {/* Browsers cut long text off when they print a text box. */}
        <p className="print-only" aria-hidden="true">
          {text}
        </p>
        {requirementIds.length > 0 && (
          <p className="traces">
            {requirementIds.map((id) => (
              <button
                key={id}
                type="button"
                className="trace"
                aria-label={`${id}: show the requirement and its evidence`}
                onClick={() => onOpenRequirement(id)}
              >
                {id}
              </button>
            ))}
          </p>
        )}
        <p className="line-meta">
          {origin && (
            <span className="origin">
              <Icon name="edit" />
              {origin === "added" ? "Added by you" : "Edited by you"}, not verified
            </span>
          )}
          {origin === "edited" && original !== null && (
            <button
              type="button"
              className="link"
              onClick={() => dispatch({ type: "edit", key, text: original })}
            >
              Restore “{original}”
            </button>
          )}
        </p>
      </div>
      <button
        type="button"
        className="button quiet remove"
        aria-label={`Remove: ${name}`}
        onClick={() => dispatch({ type: "remove", key })}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}
