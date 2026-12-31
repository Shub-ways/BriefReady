import type { ApiError, FailureCode } from "../api";
import { MAX_CODE_POINTS } from "./text";

interface Description {
  title: string;
  advice: string;
}

const LATER = "Nothing was retried automatically. You can try again when you are ready.";

const DESCRIPTIONS: Partial<Record<FailureCode, Description>> = {
  NETWORK: {
    title: "The BriefReady server could not be reached",
    advice: "Check that the backend is running and that you are online, then try again.",
  },
  TIMEOUT: {
    title: "The analysis took too long",
    advice: `This page stopped waiting, but the server may still finish the work. ${LATER}`,
  },
  UNEXPECTED_RESPONSE: {
    title: "The server sent a result that could not be verified",
    advice: "It was discarded, because its quotes did not match your text.",
  },
  INPUT_EMPTY: { title: "There is no text to analyze", advice: "Enter the client's request." },
  INPUT_TOO_LONG: {
    title: "The request is too long",
    advice: `Shorten it to ${MAX_CODE_POINTS.toLocaleString("en")} characters or fewer.`,
  },
  REQUEST_TOO_LARGE: { title: "The request is too large", advice: "Shorten it and try again." },
  INVALID_REQUEST: {
    title: "The server could not read this text",
    advice: "It may contain damaged characters. Try pasting it again as plain text.",
  },
  NO_REQUIREMENTS_FOUND: {
    title: "No project requirements were found",
    advice: "Add what the client wants made or changed, then try again.",
  },
  RATE_LIMITED: {
    title: "The analysis limit was reached",
    advice: "This server limits how many analyses can run in a given time.",
  },
  SERVER_BUSY: {
    title: "The server is busy with other analyses",
    advice: "Wait a moment, then try again.",
  },
  PROVIDER_NOT_CONFIGURED: {
    title: "AI analysis is not set up on this server",
    advice: "Whoever runs the server needs to add a valid Gemini API key and model.",
  },
  PROVIDER_RATE_LIMITED: {
    title: "The Google Gemini limit or quota was reached",
    advice: "Wait a minute and try again. If it keeps failing, the daily quota may be used up.",
  },
  PROVIDER_TIMEOUT: { title: "Google Gemini took too long to respond", advice: LATER },
  PROVIDER_UNAVAILABLE: { title: "Google Gemini is unavailable", advice: LATER },
  PROVIDER_REFUSED: {
    title: "Google Gemini declined this request",
    advice: "Its safety rules may have blocked the text. Rewording it may help.",
  },
  PROVIDER_INVALID_OUTPUT: {
    title: "The AI returned a result that could not be used",
    advice: `It was discarded, so nothing is shown. ${LATER}`,
  },
};

export function describeError(error: ApiError): Description {
  const found = DESCRIPTIONS[error.code] ?? {
    title: "Something went wrong on the server",
    advice: LATER,
  };
  if (!error.retryAfterSeconds) return found;
  return { ...found, advice: `${found.advice} Try again in ${wait(error.retryAfterSeconds)}.` };
}

function wait(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes < 90 ? `${minutes} minutes` : `about ${Math.ceil(minutes / 60)} hours`;
}
