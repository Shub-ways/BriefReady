import exampleJson from "../example/dev-06.json";
import type { AnalysisResponse } from "../contracts/generated";

/**
 * A genuine result, copied without any change from
 * evaluation/results/refinement/after-DEV-06.json. example.test.ts compares the two.
 */
export const EXAMPLE = exampleJson as unknown as AnalysisResponse;

export const EXAMPLE_LABEL = "Saved example — not live AI analysis";

export const EXAMPLE_FACTS =
  "Google Gemini (gemini-3.5-flash-lite) returned this on 31 December 2026, while BriefReady was " +
  "being developed, for a made-up request (development case DEV-06). It is shown exactly as " +
  "BriefReady processed it, mistakes included.";

export const EXAMPLE_CHOICE =
  "We chose it because it has two pairs of statements that pull against each other, which shows " +
  "the decision steps well. It is one selected case, so it says nothing about typical quality.";

/** Written by us for the demonstration. They are not answers from any client. */
export const SAMPLE_REPLIES: Readonly<Record<string, string>> = {
  "Q-001": "Offline matters most, the gym basement has no signal. It can sync later.",
  "Q-002": "One screen, but only if the workout history still fits. Otherwise separate ones.",
  "Q-003": "Not sure yet, I will ask our trainers.",
  "Q-004": "Please have it ready by 1 June.",
};
