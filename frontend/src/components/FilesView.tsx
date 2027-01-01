import { Icon } from "./Icon";

export interface FileEntry {
  title: string;
  hint: string;
  action: string;
  /** Null if this result has no such document. */
  onDownload: (() => void) | null;
}

/** Every export in one place. The same buttons are also next to what they export. */
export function FilesView({ files }: { files: FileEntry[] }) {
  return (
    <div className="files">
      <ul className="card records">
        {files.map(({ title, hint, action, onDownload }) => (
          <li key={title}>
            <div>
              <h3>{title}</h3>
              <p className="hint">{onDownload ? hint : "Not available, because nothing could be confirmed."}</p>
            </div>
            <button
              type="button"
              className="button"
              aria-label={`${action}: ${title}`}
              disabled={!onDownload}
              onClick={() => onDownload?.()}
            >
              <Icon name="download" /> {action}
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">
        For a PDF, open the brief or the checklist, choose Print, and pick “Save as PDF” as the
        printer.
      </p>
    </div>
  );
}
