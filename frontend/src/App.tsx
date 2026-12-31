import { useEffect, useRef, useState } from "react";
import { fetchHealth } from "./api";
import { Icon } from "./components/Icon";
import { Progress } from "./components/Progress";
import { RequestForm } from "./components/RequestForm";
import { Results } from "./components/Results";
import { describeError } from "./lib/errors";
import { useAnalysis } from "./useAnalysis";

export function App() {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(true);
  const [offline, setOffline] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const status = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const analysis = useAnalysis();
  const { running, cancelled, error, result, resultId } = analysis;

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal).catch(() => {
      if (!controller.signal.aborted) setOffline(true);
    });
    return () => controller.abort();
  }, []);

  // Show the results, not the form, whenever a new analysis arrives.
  useEffect(() => {
    if (resultId > 0) {
      setEditing(false);
      setOffline(false);
    }
  }, [resultId]);

  // Brings progress and problems into view, because the button is at the end of a long form.
  useEffect(() => {
    if (running || cancelled || error) status.current?.scrollIntoView({ block: "nearest" });
  }, [running, cancelled, error]);

  // The browser shows its own question before it closes or reloads the page.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function submit(submitted: string): boolean {
    const question =
      "The new results will replace your review marks, recorded decisions and the changes you have not downloaded. Analyze anyway?";
    if (unsaved && !running && !window.confirm(question)) return false;
    return analysis.submit(submitted);
  }

  function edit() {
    setEditing(true);
    setTimeout(() => input.current?.focus()); // Once the form is on the page.
  }

  function startOver() {
    if (!window.confirm("Clear the request, the results and your edits?")) return;
    analysis.reset();
    setText("");
    setEditing(true);
  }

  const failure = error && describeError(error);
  return (
    <>
      <header className="site-header">
        <div>
          <a href="/" className="brand" aria-label="BriefReady home">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <rect className="brand-page" width="32" height="32" rx="6" />
              <rect className="brand-mark" x="7" y="13" width="18" height="6" />
              <path d="M9 9.5h14M9 16h14M9 22.5h8" />
            </svg>
            BriefReady
          </a>
          <span>by ScopeProof</span>
        </div>
      </header>

      <main>
        {!result && (
          <div className="intro">
            <h1>Turn a vague client request into a clear project brief</h1>
            <p>
              Paste what the client wrote. BriefReady separates what is confirmed, unclear and
              missing, links each point to the client&rsquo;s own words, and drafts the questions,
              brief and checklist.
            </p>
          </div>
        )}

        {offline && !error && (
          <p className="notice warning" role="alert">
            <Icon name="warning" />
            <span>The BriefReady server is not responding, so analysis may not work right now.</span>
          </p>
        )}

        {(!result || editing || running) && (
          <RequestForm
            text={text}
            onTextChange={setText}
            running={running}
            hasResult={result !== null}
            onSubmit={submit}
            inputRef={input}
            onClose={() => setEditing(false)}
          />
        )}

        <div ref={status} className="run-status">
          {running && <Progress onCancel={analysis.cancel} replacing={result !== null} />}
          {cancelled && (
            <p className="notice info" role="status">
              <Icon name="info" />
              <span>
                You stopped waiting for this analysis. The text may already have reached Google
                Gemini, and the request may still count towards the usage limit.
              </span>
            </p>
          )}
          {failure && (
            <div className="notice error" role="alert">
              <Icon name="warning" />
              <div>
                <p>
                  <strong>{failure.title}</strong>
                </p>
                <p>{failure.advice}</p>
                {result && <p>The results below are from your earlier analysis.</p>}
              </div>
            </div>
          )}

        </div>

        {result && (
          <Results
            key={resultId}
            result={result}
            outdated={text !== result.original_text}
            onUnsavedChange={setUnsaved}
            actions={
              !editing &&
              !running && (
                <>
                  <button type="button" className="button" onClick={edit}>
                    <Icon name="edit" /> Edit request
                  </button>
                  <button type="button" className="button quiet" onClick={startOver}>
                    Start over
                  </button>
                </>
              )
            }
          />
        )}
      </main>

      <footer>BriefReady, made by team ScopeProof for the MeetAndHack Hackathon.</footer>
    </>
  );
}
