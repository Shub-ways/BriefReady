import { useRef } from "react";
import { Icon } from "./Icon";

interface Props {
  disabled?: boolean;
  onFile: (file: File) => void;
}

/** Reads a file only after the user picked it. Nothing is uploaded. */
export function OpenProject({ disabled, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Icon name="open" /> Open project file
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // So that the same file can be picked again.
          if (file) onFile(file);
        }}
      />
    </>
  );
}
