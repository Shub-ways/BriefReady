import { expect, test } from "vitest";
import type { AnalysisResponse } from "./contracts/generated";
import { type Draft, OUTCOMES, type Outcome, topicsOf } from "./lib/decisions";
import { EXAMPLE, SAMPLE_REPLIES } from "./lib/example";
import { recordMarkdown } from "./lib/exports";
import { SAVED_EXAMPLE } from "./lib/origin";
import {
  checkedProjectText,
  MAX_FILE_BYTES,
  parseProject,
  type Project,
  ProjectError,
  projectText,
  readProject,
} from "./lib/project";
import {
  BRIEF_SECTIONS,
  DECIDED,
  decidedBriefLines,
  decidedChecklistLines,
  nextKey,
  shownLines,
  withDecisions,
} from "./lib/workingCopy";
import completeJson from "./test/complete.fixture.json";
import unsupported from "./test/f3-unsupported-decision.project.json";
import partialJson from "./test/partial.fixture.json";
import { decide, edit, newProject } from "./test/project";

const complete = completeJson as unknown as AnalysisResponse;
const partial = partialJson as unknown as AnalysisResponse;
type Json = any;
// A glob, because the image build type-checks this file without the documentation folder.
const SAMPLES = import.meta.glob<Json>("../../docs/sample-projects/*.json", {
  eager: true,
  import: "default",
});
const NOW = "2027-01-01T10:00:00.000Z";

const draft = (change: Partial<Draft>): Draft => ({
  decisionId: null,
  requirementIds: [],
  outcome: null,
  text: "",
  condition: "",
  replyIds: [],
  ...change,
});

/** Every kind of work at once: replies, all outcomes, a deleted decision, edits and ticks. */
function busyProject(): Project {
  let p = newProject(EXAMPLE, SAVED_EXAMPLE);
  const record = (topicId: string, change: Partial<Draft>) => {
    p = decide(p, { type: "draft", topicId, draft: draft(change) });
    p = decide(p, { type: "record", topicId });
  };
  p = decide(p, { type: "add-reply", topicId: "Q-001", sample: SAMPLE_REPLIES["Q-001"] });
  p = decide(p, { type: "add-reply", topicId: "Q-002" });
  p = decide(p, { type: "edit-reply", id: "REPLY-002", text: "Ein Bildschirm 🐶\r\nwenn es passt" });
  record("Q-001", { requirementIds: ["REQ-002"], outcome: "required", text: "Offline", replyIds: ["REPLY-001"] });
  record("Q-001", { requirementIds: ["REQ-003"], outcome: "excluded", text: "No live data" });
  record("Q-002", {
    requirementIds: ["REQ-004", "REQ-005"], outcome: "conditional", text: "One screen",
    condition: "if it fits", replyIds: ["REPLY-002"],
  });
  record("Q-004", { requirementIds: ["REQ-008"], outcome: "optional", text: "Deleted later" });
  p = decide(p, { type: "delete", id: "DEC-004" });
  p = decide(p, { type: "reopen", id: "DEC-002" });
  p = decide(p, { type: "word", topicId: "Q-003", text: "Which phones?" });
  p = decide(p, { type: "draft", topicId: "Q-004", draft: draft({ requirementIds: ["REQ-008"], text: "June" }) });
  p = edit(p, "brief", { type: "edit", key: p.work.brief[0]!.key, text: "My own words" });
  p = edit(p, "brief", { type: "add", key: nextKey(p.work.brief), group: "optional" });
  p = edit(p, "brief", { type: "edit", key: "added-1", text: "An extra line" });
  p = edit(p, "checklist", { type: "toggle", key: p.work.checklist[0]!.key });
  p = edit(p, "checklist", { type: "remove", key: "DEC-003" });
  return { ...p, work: { ...p.work, title: "Gym app 💪", reviewed: ["REQ-006", "REQ-001"] } };
}

/** Changes a saved file by hand and reads it again. */
function tamper(change: (file: Json) => void, project = busyProject()): Project {
  const file: Json = JSON.parse(projectText(project, NOW));
  change(file);
  return parseProject(JSON.stringify(file));
}

const rejects = (change: (file: Json) => void) => expect(() => tamper(change)).toThrow(ProjectError);

test("the example is the unchanged result of DEV-06 from the evaluation", () => {
  // A glob, because the image build type-checks this file without the evaluation folder.
  const files = import.meta.glob<Json>("../../evaluation/results/refinement/after-DEV-06.json", {
    eager: true,
    import: "default",
  });
  const [capture] = Object.values(files);
  expect(EXAMPLE).toEqual(capture.result);
  expect(JSON.stringify(EXAMPLE)).toBe(JSON.stringify(capture.result));
  expect([capture.model, capture.prompt, capture.error]).toEqual(["gemini-3.5-flash-lite", "after", null]);
  expect(Object.keys(SAMPLE_REPLIES)).toEqual(EXAMPLE.questions.map((q) => q.id));
});

test("a file restores every reply, decision, edit, tick and mark", () => {
  const project = busyProject();
  const opened = parseProject(projectText(project, NOW));
  expect(opened.work).toEqual(project.work);
  expect(opened.result).toEqual(project.result);
  expect(opened.work.record.history.map((h) => `${h.decisionId} ${h.action}`)).toEqual([
    "DEC-001 recorded", "DEC-002 recorded", "DEC-003 recorded", "DEC-004 recorded",
    "DEC-004 deleted", "DEC-002 reopened",
  ]);
  // Saving it again changes nothing but the time.
  const again = projectText({ ...opened, origin: project.origin }, NOW);
  expect(JSON.parse(again)).toEqual(JSON.parse(projectText(project, NOW)));
});

test("complete and partial results round-trip, also without any work", () => {
  for (const result of [complete, partial, EXAMPLE]) {
    const project = newProject(result);
    const opened = parseProject(projectText(project, NOW));
    expect(opened.result).toEqual(result);
    expect(opened.work).toEqual(project.work);
  }
});

test("whatever a user does, the saved file opens again", () => {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const pick = <T,>(values: readonly T[]) => values[random(values.length)];
  const texts = ["", " ", "Offline", "if it fits", "Größe 🐶", "a\r\nb", "\ud800", "__proto__"];
  for (let run = 0; run < 60; run += 1) {
    const result = pick([complete, partial, EXAMPLE])!;
    const topics = topicsOf(result);
    let p = newProject(result);
    for (let step = 0; step < 50; step += 1) {
      const { record } = p.work;
      const topic = pick(topics)!;
      const reply = pick(record.replies);
      const decision = pick(record.decisions);
      const list = pick(["brief", "checklist"] as const)!;
      const item = pick(p.work[list]);
      const text = pick(texts)!;
      const lines = (list === "brief" ? decidedBriefLines : decidedChecklistLines)(result, record.decisions);
      const conflicts = shownLines(p.work[list], lines, record.decisions).filter((l) => l.conflict);
      const conflict = pick(conflicts);
      switch (random(14)) {
        case 0: p = decide(p, { type: "add-reply", topicId: topic.id }); break;
        case 1: if (reply) p = decide(p, { type: "edit-reply", id: reply.id, text }); break;
        case 2:
          if (reply && !record.decisions.some((d) => d.basis.some((b) => b.replyId === reply.id))) {
            p = decide(p, { type: "remove-reply", id: reply.id });
          }
          break;
        case 3: case 4: case 5: {
          const own = record.decisions.find((d) => topic.requirements.some((r) => d.requirementIds.includes(r.id)));
          const editing = random(2) ? own : undefined;
          const outcome = pick(Object.keys(OUTCOMES) as Outcome[])!;
          p = decide(p, {
            type: "draft", topicId: topic.id,
            draft: draft({
              decisionId: editing?.id ?? null, outcome, text, condition: pick(texts),
              requirementIds: editing?.requirementIds ?? topic.requirements.slice(random(2)).map((r) => r.id),
              replyIds: record.replies.filter((r) => r.topicId === topic.id).map((r) => r.id),
            }),
          });
          break;
        }
        case 6: case 7: p = decide(p, { type: "record", topicId: topic.id }); break;
        case 8: if (decision) p = decide(p, { type: "reopen", id: decision.id }); break;
        case 9: if (decision) p = decide(p, { type: "delete", id: decision.id }); break;
        case 10: p = decide(p, { type: "word", topicId: topic.id, text: random(3) ? text : null }); break;
        case 11:
          if (item) p = edit(p, list, { type: "edit", key: item.key, text: random(2) ? text : (item.original ?? text) });
          break;
        case 12:
          if (item && random(3) === 0) p = edit(p, list, { type: "remove", key: item.key });
          else if (item && list === "checklist") p = edit(p, list, { type: "toggle", key: item.key });
          break;
        case 13:
          if (conflict) {
            const own = { key: nextKey(p.work[list]), group: list === "brief" ? "open_decisions" : "added" };
            p = edit(p, list, { type: "accept", key: conflict.item.key, conflict: conflict.conflict!, own });
          } else if (result[list]) {
            const group = list === "brief" ? pick(BRIEF_SECTIONS.filter((s) => s.id !== DECIDED))!.id : "added";
            p = edit(p, list, { type: "add", key: nextKey(p.work[list]), group });
          }
          break;
      }
      expect(() => parseProject(projectText(p, NOW)), `run ${run}, step ${step}`).not.toThrow();
    }
    expect(parseProject(projectText(p, NOW)).work).toEqual(p.work);
  }
});

test("the content decides whether a file is the saved example, not what the file says", () => {
  expect(tamper((f) => (f.origin = "live-analysis")).origin).toEqual({
    source: "file", isExample: true, isFalseExample: false,
  });
  const changed = tamper((f) => (f.analysis.requirements[0].reason = "Something else"));
  expect(changed.origin).toEqual({ source: "file", isExample: false, isFalseExample: true });
  const live = parseProject(projectText(newProject(complete), NOW));
  expect(live.origin).toEqual({ source: "file", isExample: false, isFalseExample: false });
  expect(JSON.parse(projectText(live, NOW)).origin).toBe("project-file");
});

test("sample replies stay marked, even if the file denies it", () => {
  const { record } = tamper((f) => {
    f.work.replies[0].sample = false;
    f.work.decisions[0].basis[0].sample = false;
  }).work;
  expect(record.replies.map((r) => r.sample)).toEqual([true, false]);
  expect(record.decisions[0]!.basis[0]!.sample).toBe(true);
});

test("quotes and offsets must match the request text of the file", () => {
  rejects((f) => (f.analysis.requirements[0].evidence[0].start += 1));
  rejects((f) => (f.analysis.requirements[0].evidence[0].end += 1));
  rejects((f) => (f.analysis.requirements[0].evidence[0].quote += "!"));
  rejects((f) => (f.analysis.requirements[0].evidence[0].end = 999_999));
  rejects((f) => (f.analysis.requirements[0].evidence[0].start = -1));
  rejects((f) => (f.analysis.requirements[0].evidence[0].start = 0.5));
  rejects((f) => (f.analysis.requirements[0].evidence = []));
  rejects((f) => (f.analysis.original_text = `x${f.analysis.original_text}`));
});

test("references must lead somewhere", () => {
  rejects((f) => (f.analysis.questions[0].requirement_ids = ["REQ-099"]));
  rejects((f) => (f.analysis.questions[0].requirement_ids = ["REQ-001"])); // Confirmed, so not open.
  rejects((f) => (f.analysis.brief.objective = [{ text: "x", requirement_ids: ["REQ-099"] }]));
  rejects((f) => (f.work.reviewed = ["REQ-099"]));
  rejects((f) => (f.work.reviewed = ["REQ-001", "REQ-001"]));
  rejects((f) => (f.work.replies[0].topicId = "Q-099"));
  rejects((f) => (f.work.replies[1].id = "REPLY-001"));
  rejects((f) => (f.work.decisions[0].requirementIds = ["REQ-001"]));
  rejects((f) => (f.work.decisions[0].requirementIds = ["REQ-004"])); // DEC-003 has it already.
  rejects((f) => (f.work.decisions[0].basis[0].replyId = "REPLY-009"));
  rejects((f) => (f.work.drafts[0].replyIds = ["REPLY-009"]));
  rejects((f) => (f.work.drafts[0].decisionId = "DEC-009"));
  rejects((f) => (f.work.drafts[0].requirementIds = ["REQ-007"])); // Not shown in that form.
  rejects((f) => (f.work.questions[0].topicId = "REQ-001"));
  rejects((f) => (f.work.history = f.work.history.slice(1)));
  rejects((f) => (f.work.nextDecision = 4)); // Used by a deleted decision.
  rejects((f) => (f.work.nextReply = 1));
});

test("a file cannot promote an open item or pass its own text off as generated", () => {
  const open = (f: Json) => f.analysis.requirements.find((r: Json) => r.id === "REQ-002");
  rejects((f) => (open(f).status = "confirmed"));
  rejects((f) => (open(f).status = "approved"));
  rejects((f) => (f.analysis.brief.confirmed_requirements[0].text = "Approved by the client"));
  rejects((f) => f.analysis.brief.open_decisions.pop());
  rejects((f) => f.analysis.checklist.items.pop());
  rejects((f) => {
    f.work.brief[0].text = "Approved by the client";
    f.work.brief[0].original = "Approved by the client";
  });
  rejects((f) => (f.work.brief.find((i: Json) => i.decisionId === "DEC-001").group = "confirmed_requirements"));
  rejects((f) => (f.work.brief.find((i: Json) => i.key === "added-1").group = DECIDED));
  rejects((f) => (f.work.brief = f.work.brief.filter((i: Json) => i.key !== "DEC-001")));
  rejects((f) => (f.work.brief[0].done = true));
  // A decision's line with other content is accepted only because the app then marks it.
  const { work, result } = tamper((f) => {
    const line = f.work.brief.find((i: Json) => i.key === "DEC-001");
    line.text = line.original = "Approved by the client";
  });
  const { decisions } = work.record;
  const shown = shownLines(work.brief, decidedBriefLines(result, decisions), decisions);
  expect(shown.find((l) => l.item.key === "DEC-001")!.conflict?.kind).toBe("changed");
});

test("damaged, incompatible and oversized files are refused with a clear reason", async () => {
  const reason = (text: string) => {
    try {
      parseProject(text);
    } catch (error) {
      if (error instanceof ProjectError) return error.message;
      throw error;
    }
    return null;
  };
  expect(reason("")).toMatch(/not valid JSON/);
  expect(reason(projectText(busyProject(), NOW).slice(0, -50))).toMatch(/not valid JSON/);
  expect(reason("[".repeat(500_000))).toMatch(/not valid JSON/);
  for (const other of ["null", "[]", "5", '"x"', "{}", '{"format":"other"}']) {
    expect(reason(other)).toMatch(/not a BriefReady project file/);
  }
  for (const version of [0, 2, "1", null]) {
    expect(() => tamper((f) => (f.version = version))).toThrow(/version of the format/);
  }
  rejects((f) => delete f.work.history);
  rejects((f) => (f.extra = 1));
  rejects((f) => (f.work.replies = {}));
  rejects((f) => (f.work.replies[1].text = "x".repeat(20_001)));
  rejects((f) => (f.work.replies = Array(201).fill(f.work.replies[0])));
  rejects((f) => (f.analysis.requirements[0].claim = "x".repeat(601)));
  rejects((f) => (f.analysis.state = "partial"));

  const big = new File(["x".repeat(MAX_FILE_BYTES + 1)], "big.json");
  big.text = () => Promise.reject(new Error("must not be read"));
  await expect(readProject(big)).rejects.toThrow(/larger than 2 MB/);
});

test("prototype pollution is refused and errors never repeat the file", () => {
  const text = projectText(busyProject(), NOW);
  for (const key of ["__proto__", "constructor", "prototype"]) {
    const evil = `"${key}":{"isAdmin":true},`;
    expect(() => parseProject(text.replace("{", `{${evil}`))).toThrow(ProjectError);
    expect(() => parseProject(text.replace('"work": {', `"work": {${evil}`))).toThrow(ProjectError);
    expect(() => parseProject(text.replace(/"evidence": \[\s*{/, `$&${evil}`))).toThrow(ProjectError);
    rejects((f) => (f.work.questions[0].topicId = key));
    rejects((f) => (f.work.drafts[0].topicId = key));
    rejects((f) => (f.work.brief[0].key = key));
  }
  expect(({} as Json).isAdmin).toBeUndefined();
  try {
    tamper((f) => (f.work.reviewed = ["<img src=x onerror=alert(1)>"]));
    expect.unreachable();
  } catch (error) {
    expect((error as Error).message).toBe(
      "The file is damaged or was changed: work.reviewed[0] points to something unknown.",
    );
  }
});

test("a file holds only known fields and no local details", () => {
  const file = JSON.parse(projectText(busyProject(), NOW));
  expect(Object.keys(file)).toEqual(["format", "version", "saved_at", "warning", "origin", "analysis", "work"]);
  expect(file.warning).toMatch(/original request, and every reply/);
  expect(JSON.stringify(file)).not.toMatch(/api.?key|GEMINI_|[A-Z]:\\\\|\/home\/|file:/i);
});

test("files without a title still open, and a title has a limit", () => {
  expect(tamper((f) => delete f.work.title).work.title).toBeNull();
  rejects((f) => (f.work.title = "x".repeat(201)));
  rejects((f) => (f.work.title = 5));
});

test("a project that is too large is not written", () => {
  let p = newProject(EXAMPLE);
  for (let i = 0; i < 110; i += 1) {
    p = decide(p, { type: "add-reply", topicId: "Q-001", sample: "x".repeat(20_000) });
  }
  expect(checkedProjectText(p, NOW)).toBeNull();
  expect(checkedProjectText(busyProject(), NOW)).not.toBeNull();
});

test("withDecisions leaves the lines of an opened project alone", () => {
  const { work, result } = parseProject(projectText(busyProject(), NOW));
  const lines = decidedBriefLines(result, work.record.decisions);
  expect(withDecisions(work.brief, lines)).toEqual(work.brief);
});

test("the sample files in the documentation open", () => {
  const samples = Object.values(SAMPLES).map((file) => parseProject(JSON.stringify(file)));
  expect(samples.map((p) => p.origin.isExample)).toEqual([true, true]);
  expect(samples.map((p) => p.work.record.decisions.length)).toEqual([5, 4]);
});

// --- Compatibility ----------------------------------------------------------

/** Written by the app as of commit e3c68cf (Phase F3), before titles could be edited. */
const F3_FILE = unsupported as unknown as Json;

test("a file written by the earlier version opens with all its work", () => {
  expect(F3_FILE.work).not.toHaveProperty("title");
  const opened = parseProject(JSON.stringify(F3_FILE));
  expect(opened.work.title).toBeNull();
  // Saved again, it differs only in the new field and the time.
  const { title, ...work } = JSON.parse(projectText(opened, F3_FILE.saved_at)).work;
  expect(title).toBeNull();
  expect(work).toEqual(F3_FILE.work);
});

test("BriefReady does not judge whether a reply supports the decision recorded on it", () => {
  // A known limitation. All it can do is keep both in view and say that nobody checked.
  const { work, result, origin } = parseProject(JSON.stringify(F3_FILE));
  const decision = work.record.decisions.find((d) => d.id === "DEC-004")!;
  expect(decision.outcome).toBe("required");
  expect(decision.text).toBe("iPhone and Android.");
  expect(decision.basis[0]!.text).toBe("Not sure yet, I will ask our trainers.");
  const text = recordMarkdown(result, work.record, origin);
  expect(text).toMatch(/DEC-004: Required\n\niPhone and Android\.\n\n\*[^*]*not verified\.\*/);
  expect(text).toContain("> Not sure yet, I will ask our trainers.");
  expect(text).toContain("does not prove that the client agreed");
});

test("the fully addressed sample follows from the partial one, with a reply behind every decision", () => {
  const load = (name: string) => JSON.stringify(SAMPLES[`../../docs/sample-projects/${name}.json`]);
  let p = parseProject(load("partially-resolved"));
  const settle = (topicId: string, sample: string, change: Partial<Draft>) => {
    p = decide(p, { type: "add-reply", topicId, sample });
    const replyIds = [p.work.record.replies.at(-1)!.id];
    p = decide(p, { type: "draft", topicId, draft: draft({ ...change, outcome: "required", replyIds }) });
    p = decide(p, { type: "record", topicId });
  };
  settle("Q-003", "The trainers say both, so iPhone and Android please.", {
    decisionId: "DEC-004", requirementIds: ["REQ-007"], text: "iPhone and Android.",
  });
  settle("Q-004", SAMPLE_REPLIES["Q-004"]!, { requirementIds: ["REQ-008"], text: "Delivered by 1 June." });
  expect(parseProject(load("fully-addressed"))).toEqual(p);
  expect(p.work.record.replies.every((r) => r.sample)).toBe(true);
  expect(p.origin.isExample).toBe(true); // The analysis is still exactly the stored one.
});
