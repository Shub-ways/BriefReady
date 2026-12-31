import type { Dispatch } from "react";
import { downloadMarkdown } from "../lib/exports";
import {
  isChanged,
  provenance,
  type WorkingAction,
  type WorkingItem,
} from "../lib/workingCopy";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

interface Props {
  name: "brief" | "checklist";
  intro: string;
  items: WorkingItem[];
  generated: WorkingItem[];
  dispatch: Dispatch<WorkingAction>;
  groups: { id: string; title: string }[];
  /** The groups that accept new lines. The others are hidden while empty. */
  addTo: (groupId: string) => boolean;
  markdown: string;
}

/** Outlives the view, which is recreated on each tab switch, so keys never repeat. */
let addedLines = 0;

/** An editable list of generated lines, used for both the brief and the checklist. */
export function WorkingCopyView(props: Props) {
  const { name, intro, items, generated, dispatch, groups, addTo, markdown } = props;
  const changed = isChanged(items, generated);
  const removed = generated.filter((g) => !items.some((i) => i.key === g.key)).length;

  function reset() {
    if (window.confirm(`Discard your changes and restore the generated ${name}?`)) {
      dispatch({ type: "reset", items: generated });
    }
  }

  return (
    <div className="narrow">
      <div className="view-header">
        <p>{intro}</p>
        <div className="actions">
          <CopyButton text={markdown} label={`Copy ${name}`} />
          <button
            type="button"
            className="button"
            onClick={() => downloadMarkdown(`briefready-${name}.md`, markdown)}
          >
            <Icon name="download" /> Download .md
          </button>
          <button type="button" className="button" disabled={!changed} onClick={reset}>
            <Icon name="reset" /> Reset
          </button>
        </div>
      </div>
      <p className="hint">
        This is your working copy. Lines you edit or add are labelled and have not been checked
        against the request. Nothing is saved: download it before you leave this page.
        {removed > 0 && ` Generated lines removed: ${removed}.`}
      </p>

      {groups.map((group) => {
        const lines = items.filter((item) => item.group === group.id);
        if (!lines.length && !addTo(group.id)) return null;
        return (
          <section key={group.id} className="group" aria-labelledby={`${name}-${group.id}`}>
            <h3 id={`${name}-${group.id}`}>{group.title}</h3>
            {lines.length > 0 && (
              <ul className="card lines">
                {lines.map((item) => (
                  <Line
                    key={item.key}
                    item={item}
                    groupTitle={group.title}
                    checkable={name === "checklist"}
                    dispatch={dispatch}
                  />
                ))}
              </ul>
            )}
            {!lines.length && name === "brief" && <p className="empty">None identified.</p>}
            {addTo(group.id) && (
              <button
                type="button"
                className="button quiet"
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
    </div>
  );
}

interface LineProps {
  item: WorkingItem;
  groupTitle: string;
  checkable: boolean;
  dispatch: Dispatch<WorkingAction>;
}

function Line({ item, groupTitle, checkable, dispatch }: LineProps) {
  const { key, text, original, requirementIds } = item;
  const origin = provenance(item);
  const name = original ?? (text || "new line");
  return (
    <li className={item.done ? "line done" : "line"}>
      {checkable && (
        <input
          type="checkbox"
          checked={item.done}
          aria-label={`Done: ${name}`}
          onChange={() => dispatch({ type: "toggle", key })}
        />
      )}
      <div className="line-body">
        <textarea
          rows={1}
          value={text}
          autoFocus={original === null && text === ""}
          aria-label={`${groupTitle}: ${name}`}
          placeholder="Write a line. Empty lines are left out of the export."
          onChange={(event) => dispatch({ type: "edit", key, text: event.target.value })}
        />
        <p className="line-meta">
          {requirementIds.length > 0 && <span>{requirementIds.join(", ")}</span>}
          {origin && (
            <span className="origin">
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
        className="button quiet"
        aria-label={`Remove: ${name}`}
        onClick={() => dispatch({ type: "remove", key })}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}
