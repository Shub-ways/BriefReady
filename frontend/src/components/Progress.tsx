import { useEffect, useState } from "react";

export function Progress({ onCancel }: { onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="card progress" aria-label="Analysis in progress">
      <span className="spinner" aria-hidden="true" />
      <div>
        <p role="status">
          <strong>Analyzing the request…</strong>
        </p>
        <p className="hint">
          One AI step extracts requirements, code checks every quote, and a second AI step reviews
          the result. This usually takes 5 to 20 seconds. <span aria-hidden="true">{seconds} s</span>
        </p>
      </div>
      <button type="button" className="button" onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}
