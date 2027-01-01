import { type ComponentProps, useLayoutEffect, useRef } from "react";
import { MAX_CODE_POINTS } from "../lib/text";

const growsByItself = () => globalThis.CSS?.supports?.("field-sizing", "content") ?? false;

/** A text box as tall as its text. Browsers without field-sizing need help. */
export function GrowingTextarea(props: ComponentProps<"textarea"> & { value: string }) {
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (growsByItself() || !box.current) return;
    box.current.style.height = "auto";
    box.current.style.height = `${box.current.scrollHeight + 2}px`;
  }, [props.value]);

  const limit = props.maxLength ?? MAX_CODE_POINTS;
  return (
    <>
      <textarea ref={box} rows={1} maxLength={limit} {...props} />
      {props.value.length >= limit && (
        <p className="field-error" role="status">
          This box is full at {limit.toLocaleString("en")} characters. Anything after that
          was left out.
        </p>
      )}
    </>
  );
}
