import type { HealthResponse } from "./contracts/generated";

const TIMEOUT_MS = 5_000;

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch("/api/health", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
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

function isHealthResponse(body: unknown): body is HealthResponse {
  if (typeof body !== "object" || body === null) return false;
  const { status, service, version } = body as Record<string, unknown>;
  return status === "ok" && service === "briefready-api" && typeof version === "string";
}
