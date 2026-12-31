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
              <rect width="32" height="32" rx="7" />
              <path d="M9 10h14M9 16h6M14 21.5l3.2 3 6.3-7" />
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

        {result && !editing && !running ? (
          <div className="card request-bar">
            <p>
              <strong>Request:</strong> {text.trim() || "(empty)"}
            </p>
            <div className="actions">
              <button type="button" className="button" onClick={() => setEditing(true)}>
                Edit request
              </button>
              <button type="button" className="button quiet" onClick={startOver}>
                Start over
              </button>
            </div>
          </div>
        ) : (
          <RequestForm
            text={text}
            onTextChange={setText}
            running={running}
            hasResult={result !== null}
            onSubmit={analysis.submit}
            inputRef={input}
          />
        )}

        {running && <Progress onCancel={analysis.cancel} />}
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

        {result && (
          <Results key={resultId} result={result} outdated={text !== result.original_text} />
        )}
      </main>

      <footer>BriefReady, made by team ScopeProof for the MeetAndHack Hackathon.</footer>
    </>
  );
}
