import type { AnalysisResponse, ErrorCode, HealthResponse } from "./contracts/generated";
import { toUtf16Range } from "./contracts/offsets";

const HEALTH_TIMEOUT_MS = 5_000;
/** The backend allows two AI calls of 45 seconds each by default. */
export const ANALYSIS_TIMEOUT_MS = 120_000;

export type FailureCode = ErrorCode | "NETWORK" | "TIMEOUT" | "UNEXPECTED_RESPONSE";

export class ApiError extends Error {
  constructor(
    readonly code: FailureCode,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code);
  }
}

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch("/api/health", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(HEALTH_TIMEOUT_MS)]),
    });
  } catch {
    throw new Error("no response from the server");
  }
  if (!response.ok) throw new Error(`the server returned HTTP ${response.status}`);

  // A misconfigured proxy can answer 200 with an HTML page, so check the body.
  const body: unknown = await response.json().catch(() => null);
  if (!isHealthResponse(body)) throw new Error("the server sent an unexpected response");
  return body;
}

/** Sends one request and never retries. Throws ApiError on any failure. */
export async function analyze(text: string, signal: AbortSignal): Promise<AnalysisResponse> {
  const timeout = AbortSignal.timeout(ANALYSIS_TIMEOUT_MS);
  let response: Response;
  let body: unknown;
  try {
    response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ original_text: text }),
      signal: AbortSignal.any([signal, timeout]),
    });
    const raw = await response.text();
    body = parseJson(raw);
  } catch {
    throw new ApiError(timeout.aborted ? "TIMEOUT" : "NETWORK");
  }

  if (!response.ok) {
    const code = errorCodeOf(body);
    // Without the API's own error format, a proxy answered because the backend did not.
    if (!code) throw new ApiError("NETWORK");
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw new ApiError(code, retryAfter > 0 ? retryAfter : null);
  }
  if (!isAnalysisOf(text, body)) throw new ApiError("UNEXPECTED_RESPONSE");
  return body;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function errorCodeOf(body: unknown): ErrorCode | null {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" ? (code as ErrorCode) : null;
}

/**
 * The backend validates its own responses. This only checks what the screen relies on:
 * the result is for the text that was sent, and every quote is where it claims to be.
 */
function isAnalysisOf(text: string, body: unknown): body is AnalysisResponse {
  const result = body as AnalysisResponse | null;
  if (result?.original_text !== text) return false;
  if (result.state !== "complete" && result.state !== "partial") return false;
  if (!Array.isArray(result.requirements) || !Array.isArray(result.questions)) return false;
  if (!Array.isArray(result.issues)) return false;
  try {
    return result.requirements.every(
      (record) =>
        record.status === "missing" ||
        record.evidence.every((item) => {
          const range = toUtf16Range(text, item);
          return text.slice(range.start, range.end) === item.quote;
        }),
    );
  } catch {
    return false;
  }
}

function isHealthResponse(body: unknown): body is HealthResponse {
  if (typeof body !== "object" || body === null) return false;
  const { status, service, version } = body as Record<string, unknown>;
  return status === "ok" && service === "briefready-api" && typeof version === "string";
}
