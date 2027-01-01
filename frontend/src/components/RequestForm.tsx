import { type RefObject, useState } from "react";
import { EXAMPLES } from "../lib/examples";
import { countCodePoints, isBlank, MAX_CODE_POINTS } from "../lib/text";

interface Props {
  text: string;
  onTextChange: (text: string) => void;
  running: boolean;
  hasResult: boolean;
  /** Returns false if an analysis was already running. */
  onSubmit: (text: string) => boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Returns to the results without analyzing again. */
  onClose: () => void;
}

const format = (value: number) => value.toLocaleString("en");

export function RequestForm(props: Props) {
  const { text, onTextChange, running, hasResult, onSubmit, inputRef, onClose } = props;
  const [consent, setConsent] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const count = countCodePoints(text);
  const tooLong = count > MAX_CODE_POINTS;
  const textError = tooLong
    ? `Shorten the request by ${format(count - MAX_CODE_POINTS)} characters.`
    : attempted && isBlank(text)
      ? "Paste or type the client's request first."
      : null;
  const consentError = attempted && !consent ? "Tick this box to analyze the request." : null;

  function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setAttempted(true);
    if (tooLong || isBlank(text)) return inputRef.current?.focus();
    if (!consent) return document.getElementById("consent")?.focus();
    if (onSubmit(text)) {
      setConsent(false); // Consent covers one submission.
      setAttempted(false);
    }
  }

  function loadExample(example: string) {
    const isOwnText = !isBlank(text) && !EXAMPLES.some((e) => e.text === text);
    if (isOwnText && !window.confirm("Replace your text with this example?")) return;
    onTextChange(example);
    setAttempted(false);
    inputRef.current?.focus();
  }

  return (
    <div className="request-layout">
      <form className="card request-form" onSubmit={submit} noValidate>
        <div className="field-header">
          <label htmlFor="request">Client request</label>
          <button
            type="button"
            className="button quiet"
            disabled={!text || running}
            onClick={() => {
              onTextChange("");
              setAttempted(false);
              inputRef.current?.focus();
            }}
          >
            Clear
          </button>
        </div>
        <div className="examples" role="group" aria-labelledby="examples-title">
          <p id="examples-title" className="hint">
            <strong>Try a sample request.</strong> Synthetic requests written for this demo, not
            from real clients. Choosing one only fills in the text.
          </p>
          <ul>
            {EXAMPLES.map((example) => (
              <li key={example.title}>
                <button
                  type="button"
                  disabled={running}
                  aria-pressed={text === example.text}
                  onClick={() => loadExample(example.text)}
                >
                  <strong>{example.title}</strong> <span>{example.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <textarea
          id="request"
          ref={inputRef}
          value={text}
          readOnly={running}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder="Paste the client's email, message or notes here."
          aria-invalid={textError !== null}
          aria-describedby="request-error request-count"
        />
        <div className="field-footer">
          <p id="request-error" className="field-error" role="alert">
            {textError}
          </p>
          <p id="request-count" className={tooLong ? "count over" : "count"}>
            {format(count)} / {format(MAX_CODE_POINTS)} characters
          </p>
        </div>

        <div className="privacy">
          <p>
            <strong>Your text is sent to Google Gemini.</strong> On the free tier this app is set
            up for, Google may use it to improve its products. Do not enter confidential, personal
            or sensitive information. BriefReady does not store your text.
          </p>
          <label className="checkbox">
            <input
              id="consent"
              type="checkbox"
              checked={consent}
              disabled={running}
              onChange={(event) => setConsent(event.target.checked)}
              aria-invalid={consentError !== null}
              aria-describedby="consent-error"
            />
            <span>
              I agree to send this text to Google Gemini. It contains nothing confidential or
              personal.
            </span>
          </label>
          <p id="consent-error" className="field-error" role="alert">
            {consentError}
          </p>
        </div>

        <div className="actions">
          <button type="submit" className="button primary" disabled={running}>
            {running ? "Analyzing…" : "Analyze request"}
          </button>
          {hasResult && !running && (
            <button type="button" className="button" onClick={onClose}>
              Close editor
            </button>
          )}
          {hasResult && !running && (
            <p className="hint">
              A new analysis replaces the current results and your edits. Save the project first if
              you need them.
            </p>
          )}
        </div>
      </form>

      <aside className="steps" aria-labelledby="steps-title">
        <h2 id="steps-title">What happens to your text</h2>
        <ol>
          <li>
            <strong>AI extracts</strong> what the client confirmed, left unclear or did not
            mention, and quotes the request for it.
          </li>
          <li>
            <strong>Code checks</strong> that every quote is in your text, character for character.
          </li>
          <li>
            <strong>A second AI step reviews</strong> each reading. It can still be wrong.
          </li>
          <li>
            <strong>You review</strong> the items against the client&rsquo;s words, then edit and
            export the brief.
          </li>
        </ol>
      </aside>
    </div>
  );
}
