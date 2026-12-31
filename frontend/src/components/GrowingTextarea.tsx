import { type ComponentProps, useLayoutEffect, useRef } from "react";

const growsByItself = () => globalThis.CSS?.supports?.("field-sizing", "content") ?? false;

/** A text box as tall as its text. Browsers without field-sizing need help. */
export function GrowingTextarea(props: ComponentProps<"textarea"> & { value: string }) {
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (growsByItself() || !box.current) return;
    box.current.style.height = "auto";
    box.current.style.height = `${box.current.scrollHeight + 2}px`;
  }, [props.value]);

  return <textarea ref={box} rows={1} {...props} />;
}
