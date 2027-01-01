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

/** What the label means, once, above the results. */
export function OriginNotice({ origin }: { origin: Origin }) {
  if (origin.source === "live") return null;
  return (
    <div className="notice info origin-notice">
      <Icon name="info" />
      <div>
        {origin.isExample && (
          <>
            <p>{EXAMPLE_FACTS}</p>
            <p>
              {EXAMPLE_CHOICE} Sample client replies here are made up too.
            </p>
          </>
        )}
        {origin.source === "file" && <p>{FILE_LIMITS}</p>}
        {origin.isFalseExample && (
          <p>
            <strong>
              The file calls itself BriefReady&rsquo;s saved example, but its analysis is a different
              one.
            </strong>
          </p>
        )}
        <p>Nothing was sent to Google Gemini to show this.</p>
      </div>
    </div>
  );
}
