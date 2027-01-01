import { EXAMPLE } from "../lib/example";
import { STATUS_LABELS } from "../lib/requirements";
import { segmentText } from "../lib/text";
import { Icon } from "./Icon";
import { OpenProject } from "./OpenProject";
import { STATUS_ICONS } from "./RequirementsView";

interface Props {
  disabled: boolean;
  onStart: () => void;
  onExample: () => void;
  onFile: (file: File) => void;
}

/** What the app does, and the three ways to begin. */
export function Hero({ disabled, onStart, onExample, onFile }: Props) {
  return (
    <div className="hero">
      <div className="intro">
        <h1>Turn a vague client request into a brief you can trace</h1>
        <p>
          BriefReady separates what the client confirmed from what is unclear or missing, and ties
          each point to the client&rsquo;s own words. You settle the open questions, then hand over a
          clear brief.
        </p>
        <div className="hero-actions" role="group" aria-label="Ways to start">
          <button type="button" className="button primary" disabled={disabled} onClick={onStart}>
            <Icon name="edit" /> Paste a client request
          </button>
          <button type="button" className="button" disabled={disabled} onClick={onExample}>
            <Icon name="next" /> Explore the saved example
          </button>
          <OpenProject disabled={disabled} onFile={onFile} />
        </div>
        <p className="hint">
          The example is a stored result and uses no live AI. Your own request goes to Google Gemini
          only after you agree. A project file stays in your browser.
        </p>
      </div>
      <Preview />
    </div>
  );
}

const SHOWN = "REQ-002";

/** One finding of the saved example, drawn from its data. Nothing in it is written for show. */
function Preview() {
  const record = EXAMPLE.requirements.find((r) => r.id === SHOWN)!;
  const question = EXAMPLE.questions.find((q) => q.requirement_ids.includes(SHOWN))!;
  if (record.status === "missing") return null;
  const [evidence] = record.evidence;
  return (
    <figure className="preview">
      <figcaption>From the saved example. Not a live analysis.</figcaption>
      <blockquote className="letter">
        {segmentText(EXAMPLE.original_text, [{ key: SHOWN, evidence }]).map((segment, index) =>
          segment.keys.length ? (
            <mark key={index}>{segment.text}</mark>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </blockquote>
      <div className="preview-note">
        <p>
          <span className={`status ${record.status}`}>
            <Icon name={STATUS_ICONS[record.status]} /> {STATUS_LABELS[record.status]}
          </span>{" "}
          <span className="hint">{record.id}</span>
        </p>
        <p>
          <strong>{record.claim}</strong>
        </p>
        <p className="hint">{record.reason}</p>
        <p className="preview-question">
          <span className="hint">Question to ask</span>
          {question.question}
        </p>
      </div>
    </figure>
  );
}
