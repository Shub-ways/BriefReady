import { Icon } from "./Icon";
import { OpenProject } from "./OpenProject";

interface Props {
  disabled: boolean;
  onExample: () => void;
  onFile: (file: File) => void;
}

/** The ways to start without AI. Kept apart from the form, which runs a live analysis. */
export function StartOptions({ disabled, onExample, onFile }: Props) {
  return (
    <section className="start-options" aria-label="Start without a live analysis">
      <div className="card">
        <h2>Explore a saved example</h2>
        <p>
          A real Gemini result from 31 December 2026 for a made-up request. It is not live, uses no
          AI and needs no consent.
        </p>
        <button type="button" className="button" disabled={disabled} onClick={onExample}>
          <Icon name="next" /> Explore the saved example
        </button>
      </div>
      <div className="card">
        <h2>Continue a saved project</h2>
        <p>
          Open a project file that you saved from BriefReady. It is read in your browser and not
          sent anywhere.
        </p>
        <OpenProject disabled={disabled} onFile={onFile} />
      </div>
    </section>
  );
}
