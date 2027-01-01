import { useEffect, useRef } from "react";
import { FILE_WARNING } from "../lib/project";
import { Icon } from "./Icon";

interface Props {
  /** Set after a save that could not produce a file the app can open again. */
  failed: boolean;
  onSave: () => void;
  onClose: () => void;
}

/** Says what the file will contain before it is written. */
export function SaveProject({ failed, onSave, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus(), []);
  return (
    <div
      ref={panel}
      className="notice warning save-project"
      role="group"
      aria-labelledby="save-project-title"
      tabIndex={-1}
    >
      <Icon name="warning" />
      <div>
        <p id="save-project-title">
          <strong>Before you save: this file contains client text</strong>
        </p>
        <p>
          {FILE_WARNING} It is not encrypted. It is saved only where you put it, and BriefReady keeps
          no copy.
        </p>
        {failed && (
          <p className="field-error" role="alert">
            This project could not be saved, probably because it is larger than a project file can
            be. Download the brief, checklist and decision record instead.
          </p>
        )}
        <div className="actions">
          <button type="button" className="button primary" onClick={onSave}>
            <Icon name="download" /> Download project file
          </button>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
