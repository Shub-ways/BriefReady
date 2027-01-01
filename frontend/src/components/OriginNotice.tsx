import { EXAMPLE_CHOICE, EXAMPLE_FACTS } from "../lib/example";
import { FILE_LIMITS, type Origin, originLabel } from "../lib/origin";
import { Icon } from "./Icon";

/** Stays at the top of the window, and on every printed page, while a saved result is shown. */
export function OriginBar({ origin }: { origin: Origin }) {
  const label = originLabel(origin);
  if (!label) return null;
  return (
    <p className={origin.isExample ? "origin-bar example" : "origin-bar"} role="note">
      <Icon name="info" /> {label}
    </p>
  );
}

/** What the label means. The first line says the essential part, the rest opens below it. */
export function OriginNotice({ origin }: { origin: Origin }) {
  if (origin.source === "live") return null;
  return (
    <>
      <details className="notice info origin-notice">
        <summary>
          <Icon name="info" />
          {origin.isExample
            ? "A stored Gemini result for a made-up request. Nothing was sent to Google Gemini to show it."
            : "Opened from a file. Nothing was sent to Google Gemini, and the contents are not verified."}{" "}
          <span className="more">{origin.isExample ? "Why this example?" : "What was checked?"}</span>
        </summary>
        {origin.isExample && (
          <>
            <p>{EXAMPLE_FACTS}</p>
            <p>{EXAMPLE_CHOICE} Sample client replies here are made up too.</p>
          </>
        )}
        {origin.source === "file" && <p>{FILE_LIMITS}</p>}
      </details>
      {origin.isFalseExample && (
        <p className="notice warning">
          <Icon name="warning" />
          <strong>
            The file calls itself BriefReady&rsquo;s saved example, but its analysis is a different
            one.
          </strong>
        </p>
      )}
    </>
  );
}
