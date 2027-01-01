import { useCallback, useEffect, useRef, useState } from "react";
import { analyze, ApiError } from "./api";
import type { AnalysisResponse } from "./contracts/generated";
import { LIVE, type Origin } from "./lib/origin";
import type { ProjectWork } from "./lib/project";

export interface AnalysisState {
  running: boolean;
  cancelled: boolean;
  error: ApiError | null;
  /** The latest result. It stays on screen if a later analysis fails or is cancelled. */
  result: AnalysisResponse | null;
  /** Where the result came from. Only a successful live analysis sets it to LIVE. */
  origin: Origin;
  /** What a project file restored. Null for a new result. */
  work: ProjectWork | null;
  /** Changes with every new result, so edits never carry over to a different analysis. */
  resultId: number;
}

const INITIAL: AnalysisState = {
  running: false,
  cancelled: false,
  error: null,
  result: null,
  origin: LIVE,
  work: null,
  resultId: 0,
};

export function useAnalysis() {
  const [state, setState] = useState(INITIAL);
  // The request in flight. A ref, because two clicks can arrive before React re-renders.
  const active = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );

  /** Returns false, and sends nothing, if an analysis is already running. */
  const submit = useCallback((text: string): boolean => {
    if (active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    setState((s) => ({ ...s, running: true, cancelled: false, error: null }));

    const finish = (update: (s: AnalysisState) => AnalysisState) => {
      if (active.current !== controller) return; // Cancelled or replaced: ignore it.
      active.current = null;
      setState(update);
    };
    analyze(text, controller.signal).then(
      (result) =>
        finish((s) => ({ ...INITIAL, result, resultId: s.resultId + 1 })),
      (error: unknown) =>
        finish((s) => ({
          ...s,
          running: false,
          error: error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR"),
        })),
    );
    return true;
  }, []);

  /** Shows a saved result without any request. Returns false while an analysis is running. */
  const open = useCallback(
    (result: AnalysisResponse, origin: Origin, work: ProjectWork | null): boolean => {
      if (active.current) return false;
      setState((s) => ({ ...INITIAL, result, origin, work, resultId: s.resultId + 1 }));
      return true;
    },
    [],
  );

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current.abort();
    active.current = null;
    setState((s) => ({ ...s, running: false, cancelled: true }));
  }, []);

  const reset = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setState((s) => ({ ...INITIAL, resultId: s.resultId }));
  }, []);

  return { ...state, submit, open, cancel, reset };
}
