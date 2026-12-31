import { useEffect, useState } from "react";
import { Icon } from "./Icon";

interface Props {
  text: string;
  label: string;
  /** For screen readers, when several buttons share the same label. */
  description?: string;
  className?: string;
}

export function CopyButton({ text, label, description, className = "button" }: Props) {
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), 2500);
    return () => clearTimeout(timer);
  }, [outcome]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setOutcome("copied");
    } catch {
      setOutcome("failed"); // Blocked by the browser, or the page is not on HTTPS.
    }
  }

  const message = outcome === "copied" ? "Copied" : outcome === "failed" ? "Copy failed" : null;
  return (
    <>
      <button type="button" className={className} aria-label={description} onClick={copy}>
        <Icon name={outcome === "copied" ? "check" : outcome === "failed" ? "warning" : "copy"} />
        {message ?? label}
      </button>
      <span role="status" className="visually-hidden">
        {message}
      </span>
    </>
  );
}
