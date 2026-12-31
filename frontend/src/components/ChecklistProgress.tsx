import type { WorkingItem } from "../lib/workingCopy";

const OTHERS = [
  { id: "conditional", title: "Conditional", hint: "only if the condition is met" },
  { id: "optional", title: "Optional", hint: "not a commitment" },
  { id: "added", title: "Added by you", hint: "not from the request" },
];

/** Each group is counted on its own, so optional work never looks like committed work. */
export function ChecklistProgress({ items }: { items: WorkingItem[] }) {
  const tally = (group: string) => {
    const lines = items.filter((item) => item.group === group && item.text.trim());
    return { done: lines.filter((item) => item.done).length, total: lines.length };
  };
  const required = tally("required");
  return (
    <div className="tally">
      {required.total > 0 ? (
        <>
          <p>
            <strong>Required</strong>{" "}
            <span>
              {required.done} of {required.total} done
            </span>
          </p>
          <progress max={required.total} value={required.done} aria-label="Required items done" />
        </>
      ) : (
        <p>There are no required items.</p>
      )}
      <ul>
        {OTHERS.map(({ id, title, hint }) => {
          const { done, total } = tally(id);
          if (!total) return null;
          return (
            <li key={id}>
              <span>
                {title}
                <small>{hint}</small>
              </span>{" "}
              <span>
                {done} of {total} done
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
