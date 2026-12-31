import {
  GROUPS,
  type GroupId,
  groupOf,
  MODALITY_LABELS,
  type Requirement,
  type Status,
  STATUS_LABELS,
} from "../lib/requirements";
import { Icon, type IconName } from "./Icon";
import type { Selection } from "./SourcePanel";

export type Filter = Status | "all";

const FILTERS: Filter[] = ["all", "confirmed", "unclear", "missing"];
const STATUS_ICONS: Record<Status, IconName> = {
  confirmed: "check",
  unclear: "question",
  missing: "gap",
};
const GROUP_ICONS: Partial<Record<GroupId, IconName>> = {
  excluded: "ban",
  conditional: "branch",
  optional: "star",
};

interface Props {
  requirements: readonly Requirement[];
  filter: Filter;
  onFilterChange: (filter: Filter) => void;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
}

export const requirementElementId = (id: string) => `requirement-${id}`;

export function RequirementsView(props: Props) {
  const { requirements, filter, onFilterChange, selection, onSelect } = props;
  const count = (f: Filter) =>
    f === "all" ? requirements.length : requirements.filter((r) => r.status === f).length;

  return (
    <div>
      <div className="filters" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`filter ${f}`}
            aria-pressed={filter === f}
            onClick={() => onFilterChange(f)}
          >
            {f !== "all" && <Icon name={STATUS_ICONS[f]} />}
            {f === "all" ? "All" : STATUS_LABELS[f]} <strong>{count(f)}</strong>
          </button>
        ))}
      </div>
      {count(filter) === 0 && <p className="empty">No items have this status.</p>}
      {GROUPS.map((group) => {
        const records = requirements.filter(
          (r) => groupOf(r) === group.id && (filter === "all" || r.status === filter),
        );
        if (!records.length) return null;
        const icon = GROUP_ICONS[group.id];
        return (
          <section key={group.id} className="group" aria-labelledby={`group-${group.id}`}>
            <h3 id={`group-${group.id}`}>
              {icon && <Icon name={icon} />}
              {group.title}
            </h3>
            <p className="hint">{group.hint}</p>
            <ul>
              {records.map((record) => (
                <RequirementCard
                  key={record.id}
                  record={record}
                  selectedIndex={selection?.requirement.id === record.id ? selection.index : null}
                  onSelect={(index) => onSelect({ requirement: record, index })}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

interface CardProps {
  record: Requirement;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
}

function RequirementCard({ record, selectedIndex, onSelect }: CardProps) {
  const isExclusion = record.status === "confirmed" && record.modality === "excluded";
  return (
    <li
      id={requirementElementId(record.id)}
      className={`card requirement ${record.status}`}
      tabIndex={-1}
      aria-labelledby={`${record.id}-claim`}
    >
      <p className="requirement-meta">
        <span className={`status ${record.status}`}>
          <Icon name={STATUS_ICONS[record.status]} />
          {isExclusion ? "Confirmed exclusion" : STATUS_LABELS[record.status]}
        </span>
        <span>{record.id}</span>
        <span className="category">{record.category}</span>
        {record.modality !== "undetermined" && !isExclusion && groupOf(record) !== "facts" && (
          <span>
            {record.status === "unclear" && "Reads as "}
            {record.status === "unclear"
              ? MODALITY_LABELS[record.modality].toLowerCase()
              : MODALITY_LABELS[record.modality]}
          </span>
        )}
      </p>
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
                  <Icon name="target" />
                  {selectedIndex === index ? "Highlighted" : "Show in request"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
