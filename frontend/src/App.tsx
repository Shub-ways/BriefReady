import { useEffect, useRef, useState } from "react";
import { fetchHealth } from "./api";
import { Icon } from "./components/Icon";
import { OpenProject } from "./components/OpenProject";
import { OriginBar } from "./components/OriginNotice";
import { Progress } from "./components/Progress";
import { RequestForm } from "./components/RequestForm";
import { Results } from "./components/Results";
import { StartOptions } from "./components/StartOptions";
import type { AnalysisResponse } from "./contracts/generated";
import { describeError } from "./lib/errors";
import { EXAMPLE } from "./lib/example";
import { EXAMPLES } from "./lib/examples";
import { type Origin, SAVED_EXAMPLE } from "./lib/origin";
import { ProjectError, type ProjectWork, readProject } from "./lib/project";
import { isBlank } from "./lib/text";
import { useAnalysis } from "./useAnalysis";

const EARLIER_RESULTS: Record<Origin["source"], string> = {
  live: "The results below are from your earlier analysis.",
  example: "Below is still the saved example. It is not a result of this request.",
  file: "Below is still the project file you opened. It is not a result of this request.",
};

export function App() {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(true);
  const [offline, setOffline] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const status = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const analysis = useAnalysis();
  const { running, cancelled, error, result, origin, resultId } = analysis;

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
      if (origin.source === "live") setOffline(false);
    }
  }, [resultId, origin]);

  // Brings progress and problems into view, because the button is at the end of a long form.
  useEffect(() => {
    if (running || cancelled || error || fileError) status.current?.scrollIntoView({ block: "nearest" });
  }, [running, cancelled, error, fileError]);

  // The browser shows its own question before it closes or reloads the page.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function submit(submitted: string): boolean {
    const question =
      "The new results will replace your review marks, recorded decisions and the changes you have not saved. Analyze anyway?";
    if (unsaved && !running && !window.confirm(question)) return false;
    setFileError(null);
    return analysis.submit(submitted);
  }

  /** What opening something else would throw away, or null. */
  function atRisk(): string | null {
    if (unsaved) return "your unsaved replies, decisions, edits and review marks";
    // Another analysis would use up quota and could turn out differently.
    if (result && origin.source === "live") return "the current analysis";
    const isOwnText =
      !isBlank(text) && text !== result?.original_text && !EXAMPLES.some((e) => e.text === text);
    return isOwnText ? "the text in the editor" : null;
  }

  function openSaved(saved: AnalysisResponse, from: Origin, work: ProjectWork | null) {
    const loss = atRisk();
    if (loss && !window.confirm(`Opening this replaces ${loss}. Continue?`)) return;
    if (!analysis.open(saved, from, work)) return;
    setText(saved.original_text);
    setFileError(null);
  }

  // Reading takes a moment, so the answer must meet the state of the app at that time.
  const openLatest = useRef(openSaved);
  openLatest.current = openSaved;

  async function openFile(file: File) {
    setFileError(null);
    try {
      const { result: saved, origin: from, work } = await readProject(file);
      openLatest.current(saved, from, work);
    } catch (problem) {
      setFileError(
        problem instanceof ProjectError ? problem.message : "The file could not be read.",
      );
    }
  }

  function edit() {
    setEditing(true);
    setTimeout(() => input.current?.focus()); // Once the form is on the page.
  }

  function startOver() {
    if (!window.confirm("Clear the request, the results and your edits?")) return;
    analysis.reset();
    setFileError(null);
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

      {result && <OriginBar origin={origin} />}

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

        {!result && (
          <StartOptions
            disabled={running}
            onExample={() => openSaved(EXAMPLE, SAVED_EXAMPLE, null)}
            onFile={openFile}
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
                {result && <p>{EARLIER_RESULTS[origin.source]}</p>}
              </div>
            </div>
          )}
          {fileError && (
            <div className="notice error" role="alert">
              <Icon name="warning" />
              <div>
                <p>
                  <strong>The project file was not opened</strong>
                </p>
                <p>{fileError}</p>
                <p>Your current work has not changed.</p>
              </div>
            </div>
          )}
        </div>

        {result && (
          <Results
            key={resultId}
            result={result}
            origin={origin}
            work={analysis.work}
            outdated={text !== result.original_text}
            onUnsavedChange={setUnsaved}
            actions={
              !editing &&
              !running && (
                <>
                  <button type="button" className="button" onClick={edit}>
                    <Icon name="edit" /> Edit request
                  </button>
                  <OpenProject onFile={openFile} />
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
