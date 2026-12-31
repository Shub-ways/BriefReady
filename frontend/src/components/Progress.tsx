import { useEffect, useState } from "react";

interface Props {
  onCancel: () => void;
  /** Earlier results are still on screen. */
  replacing: boolean;
}

export function Progress({ onCancel, replacing }: Props) {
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
          This usually takes 5 to 20 seconds. <span aria-hidden="true">{seconds} s</span>
        </p>
        {replacing && (
          <p className="hint">
            When it finishes, it replaces the results below. Changes you make to them now are lost.
          </p>
        )}
      </div>
      <button type="button" className="button" onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}
