import { useEffect, useState } from "react";
import { fetchHealth } from "./api";

type Connection =
  | { state: "checking" }
  | { state: "connected"; version: string }
  | { state: "failed"; reason: string };

export function App() {
  const [connection, setConnection] = useState<Connection>({ state: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setConnection({ state: "checking" });
    fetchHealth(controller.signal).then(
      (health) => {
        if (!controller.signal.aborted) {
          setConnection({ state: "connected", version: health.version });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const reason = error instanceof Error ? error.message : "Unknown error";
          setConnection({ state: "failed", reason });
        }
      },
    );
    return () => controller.abort();
  }, [attempt]);

  return (
    <main>
      <h1>BriefReady</h1>
      <p>Turns vague client requests into clear, evidence-grounded project briefs.</p>
      <p role="status" className={`status ${connection.state}`}>
        {connection.state === "checking" && "Checking the backend…"}
        {connection.state === "connected" && `Backend connected (v${connection.version})`}
        {connection.state === "failed" && `Backend unavailable: ${connection.reason}`}
      </p>
      <button
        type="button"
        disabled={connection.state === "checking"}
        onClick={() => setAttempt((n) => n + 1)}
      >
        Check again
      </button>
      <p className="note">The analysis screen is not built yet. The API is ready at /api/analyze.</p>
    </main>
  );
}
