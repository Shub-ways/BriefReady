import { type Decision, decisionFor, isOpen, OUTCOMES } from "../lib/decisions";
import {
  type GroupBy,
  groupOf,
  MODALITY_LABELS,
  type RecordGroup,
  type Requirement,
  type ReviewFilter,
  type Status,
  STATUS_LABELS,
  type View,
} from "../lib/requirements";
import { Icon, type IconName } from "./Icon";
import type { Selection } from "./SourcePanel";

export const STATUS_ICONS: Record<Status, IconName> = {
  confirmed: "check",
  unclear: "question",
  missing: "gap",
};
export const MODALITY_ICONS: Record<keyof typeof MODALITY_LABELS, IconName> = {
  required: "target",
  excluded: "ban",
  conditional: "branch",
  optional: "star",
};

interface Props {
  groups: RecordGroup[];
  total: number;
  view: View;
  onViewChange: (change: Partial<View>) => void;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  reviewed: ReadonlySet<string>;
  onToggleReviewed: (id: string) => void;
  decisions: readonly Decision[];
  onDecide: (id: string) => void;
  cameFrom: CameFrom | null;
}

/** The way back after a link opened a requirement. */
export interface CameFrom {
  id: string;
  label: string;
  onReturn: () => void;
}

export const requirementElementId = (id: string) => `requirement-${id}`;

export function RequirementsView(props: Props) {
  const { groups, total, view, onViewChange, selection, onSelect, reviewed, onToggleReviewed } =
    props;

  return (
    <div className="requirements">
      <div className="toolbar">
        <div className="review-count">
          <p role="status">
            <strong>
              {reviewed.size} of {total}
            </strong>{" "}
            reviewed by you
          </p>
          <progress
            max={total}
            value={reviewed.size}
            aria-label="Items you have marked as reviewed"
          />
        </div>
        <label className="select">
          <span>Show</span>
          <select
            id="review-filter"
            value={view.review}
            onChange={(e) => onViewChange({ review: e.target.value as ReviewFilter })}
          >
            <option value="all">All items</option>
            <option value="open">Not reviewed yet</option>
            <option value="reviewed">Reviewed by you</option>
          </select>
        </label>
        <label className="select">
          <span>Group by</span>
          <select
            value={view.groupBy}
            onChange={(e) => onViewChange({ groupBy: e.target.value as GroupBy })}
          >
            <option value="kind">Kind</option>
            <option value="category">Topic</option>
          </select>
        </label>
        <p className="hint">
          Your marks are personal notes. They do not verify an item or change its AI status, and
          only a saved project keeps them.
        </p>
      </div>
      {groups.length === 0 &&
        (view.review === "all" ? (
          <p className="empty">No items have this status.</p>
        ) : (
          <div className="empty">
            <p>No items match these filters.</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                onViewChange({ status: "all", review: "all" });
                document.getElementById("review-filter")?.focus();
              }}
            >
              Show all items
            </button>
          </div>
        ))}
      {groups.map((group) => (
        <section key={group.id} className="group" aria-labelledby={`group-${group.id}`}>
          <div className="group-header">
            <h3 id={`group-${group.id}`}>{group.title}</h3>
            {group.hint && <p className="hint">{group.hint}</p>}
          </div>
          <ul className="card records">
            {group.records.map((record) => (
              <RequirementCard
                key={record.id}
                record={record}
                selectedIndex={selection?.requirement.id === record.id ? selection.index : null}
                onSelect={(index) => onSelect({ requirement: record, index })}
                reviewed={reviewed.has(record.id)}
                onToggleReviewed={() => onToggleReviewed(record.id)}
                decision={decisionFor(props.decisions, record.id)}
                onDecide={() => props.onDecide(record.id)}
                cameFrom={props.cameFrom?.id === record.id ? props.cameFrom : null}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface CardProps {
  record: Requirement;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  reviewed: boolean;
  onToggleReviewed: () => void;
  decision: Decision | undefined;
  onDecide: () => void;
  cameFrom: CameFrom | null;
}

function RequirementCard(props: CardProps) {
  const { record, selectedIndex, onSelect, reviewed, onToggleReviewed, decision, onDecide } = props;
  const { cameFrom } = props;
  const isExclusion = record.status === "confirmed" && record.modality === "excluded";
  const classes = ["requirement", record.status, selectedIndex !== null && "active"];
  return (
    <li
      id={requirementElementId(record.id)}
      className={classes.filter(Boolean).join(" ")}
      tabIndex={-1}
      aria-labelledby={`${record.id}-claim`}
    >
      {cameFrom && (
        <button type="button" className="link return" onClick={cameFrom.onReturn}>
          <Icon name="previous" /> {cameFrom.label}
        </button>
      )}
      <div className="requirement-meta">
        <span className={`status ${record.status}`}>
          <Icon name={STATUS_ICONS[record.status]} />
          {isExclusion ? "Confirmed exclusion" : STATUS_LABELS[record.status]}
        </span>
        <ModalityBadge record={record} />
        <span className="category">{record.category}</span>
        <span>{record.id}</span>
      </div>
      <h4 id={`${record.id}-claim`}>{record.claim}</h4>
      {record.status !== "missing" && record.condition && (
        <p className="condition">
          <strong>Condition:</strong> {record.condition}
        </p>
      )}
      <p className="reason">{record.reason}</p>
      {record.status !== "missing" && (
        <ul className="quotes" aria-label="Evidence">
          {record.evidence.map((item, index) => (
            <li key={index}>
              <button
                type="button"
                aria-pressed={selectedIndex === index}
                onClick={() => onSelect(index)}
              >
                <q>{item.quote}</q>
                <span className="quote-action">
                  {selectedIndex === index ? "Highlighted" : "Show in request"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {isOpen(record) && (
        <p className="decision-state">
          {decision ? (
            <span className="origin">
              Your record {decision.id}: {OUTCOMES[decision.outcome].title.toLowerCase()}, not
              verified
            </span>
          ) : (
            <span>No decision recorded</span>
          )}
          <button
            type="button"
            className="link"
            aria-label={decision ? `Open ${decision.id}` : `Record a decision for ${record.id}`}
            onClick={onDecide}
          >
            {decision ? "Open" : "Record a decision"}
          </button>
        </p>
      )}
      <ReviewMark id={record.id} checked={reviewed} onToggle={onToggleReviewed} />
    </li>
  );
}

function ModalityBadge({ record }: { record: Requirement }) {
  if (record.modality === "undetermined") return null;
  if (groupOf(record) === "facts") return <span className="modality">Background</span>;
  const label = MODALITY_LABELS[record.modality];
  return (
    <span className="modality">
      <Icon name={MODALITY_ICONS[record.modality]} />
      {record.status === "unclear" ? `Reads as ${label.toLowerCase()}` : label}
    </span>
  );
}

interface ReviewMarkProps {
  id: string;
  checked: boolean;
  onToggle: () => void;
}

/** The user's own note. It never changes the record or its AI status. */
export function ReviewMark({ id, checked, onToggle }: ReviewMarkProps) {
  return (
    <label className="review-mark">
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span>
        Reviewed by you<span className="visually-hidden">: {id}</span>
      </span>
    </label>
  );
}
