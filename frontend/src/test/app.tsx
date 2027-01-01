import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, vi } from "vitest";
import { App } from "../App";
import type { AnalysisResponse } from "../contracts/generated";
import completeJson from "./complete.fixture.json";
import partialJson from "./partial.fixture.json";

// Scripted AI output passed through the real backend pipeline. Not live Gemini results.
// backend/tests/test_frontend_fixtures.py checks both files against the contract.
export const complete = completeJson as unknown as AnalysisResponse;
export const partial = partialJson as unknown as AnalysisResponse;

type Handler = (body: { original_text: string }, signal: AbortSignal) => Promise<Response>;

/** Replaces the network. Returns the list of analysis requests that were sent. */
export function mockApi(handler: Handler) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url === "/api/health") {
      return Promise.resolve(
        Response.json({ status: "ok", service: "briefready-api", version: "test" }),
      );
    }
    const body = JSON.parse(init.body as string) as { original_text: string };
    sent.push(body.original_text);
    return handler(body, init.signal!);
  });
  return sent;
}

export const reply = (body: unknown, status = 200, headers?: HeadersInit): Handler =>
  async () => Response.json(body, { status, headers });

export const failWith = (code: string, status: number, headers?: HeadersInit) =>
  reply({ error: { code, message: "SERVER TEXT", retryable: true } }, status, headers);

/** A response the test completes when it wants to. */
export function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
}

export const requestBox = () => screen.getByLabelText<HTMLTextAreaElement>("Client request");
export const consentBox = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /agree/ });
export const analyzeButton = () => screen.getByRole("button", { name: /^Analyz/ });

export function open() {
  const user = userEvent.setup();
  render(<App />);
  return user;
}

export type User = ReturnType<typeof userEvent.setup>;

export async function submit(user: User, text: string) {
  await user.clear(requestBox());
  await user.click(requestBox());
  await user.paste(text);
  await user.click(consentBox());
  await user.click(analyzeButton());
}

export async function openResult(result: AnalysisResponse, tab?: string) {
  mockApi(reply(result));
  const user = open();
  await submit(user, result.original_text);
  await screen.findByRole("tablist");
  if (tab) await goTo(user, tab);
  return user;
}

/** Opens a part of the workspace: a step, or a document within the last step. */
export async function goTo(user: User, part: string) {
  const step = { Requirements: /^Understand/, Questions: /^Decide/ }[part];
  await user.click(screen.getByRole("tab", { name: step ?? /^Deliver/ }));
  if (!step) await user.click(screen.getByRole("button", { name: part }));
}

export function setUpDom() {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout.
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
}
