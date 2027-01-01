import type { ShownLine } from "../lib/workingCopy";

const OTHERS = [
  { id: "conditional", title: "Conditional", hint: "only if the condition is met" },
  { id: "optional", title: "Optional", hint: "not a commitment" },
  { id: "added", title: "Added by you", hint: "not from the request" },
];

/** A line that nothing supports any more, or that is listed twice, would distort the counts. */
const isCounted = ({ conflict }: ShownLine) =>
  conflict?.kind !== "reopened" && conflict?.kind !== "duplicate";

/** Each group is counted on its own, so optional work never looks like committed work. */
export function ChecklistProgress({ lines }: { lines: ShownLine[] }) {
  const written = lines.filter(({ item }) => item.text.trim());
  const tally = (group: string) => {
    const counted = written.filter((l) => l.item.group === group && isCounted(l));
    return {
      done: counted.filter((l) => l.item.done).length,
      total: counted.length,
      decided: counted.filter((l) => l.item.decisionId).length,
    };
  };
  const required = tally("required");
  const uncounted = written.filter((l) => !isCounted(l)).length;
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
          {required.decided > 0 && (
            <p className="hint">From decisions you recorded, not verified: {required.decided}</p>
          )}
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
      {uncounted > 0 && <p className="hint">Not counted until you choose: {uncounted}</p>}
    </div>
  );
}
