// What is checked. Every check gets its own browser window and its own local server.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key, sleep } from "./browser.mjs";
import { AUDITS } from "./page-audits.mjs";

const LABEL = "Saved example — not live AI analysis";
const REOPENED = `${LABEL} (opened from a project file)`;
const PARTS = ["requirements", "questions", "brief", "checklist"];
const RESULTS = `return !!document.querySelector('[role="tablist"]')`;
const SAMPLES = fileURLToPath(new URL("../docs/sample-projects/", import.meta.url));
const sample = (name) => fs.readFileSync(path.join(SAMPLES, name), "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const label = (p) => p.run(`return document.querySelector(".origin-bar")?.textContent.trim() ?? null`);
const open = (p) => p.run(`return document.querySelector(".rail [role=status]").textContent`);
const text = (p) => p.run(`return document.body.innerText`);

/** Only what the AI said about each requirement, without the user's marks and decisions. */
async function aiFindings(p) {
  await p.goTo("requirements");
  return p.run(`
    return [...document.querySelectorAll(".requirement")].map((e) =>
      [e.id, ...[".status", "h4", ".reason"].map((css) => e.querySelector(css)?.textContent), ...[...e.querySelectorAll("q")].map((q) => q.textContent)])`);
}

async function openExample(p, server) {
  await p.open(server.url);
  await p.click("Explore the saved example");
  await p.until(RESULTS);
}

async function audit(p, ok, name) {
  for (const [rule, script] of Object.entries(AUDITS)) {
    const found = await p.run(script);
    ok(!found.length, `${name}: ${rule}`, found);
  }
}

/** Everything a user can see of the project, part by part. */
async function everything(p) {
  const seen = {};
  for (const part of PARTS) {
    await p.goTo(part);
    seen[part] = await p.run(`
      const panel = document.querySelector("#tab-panel");
      return [
        [...panel.querySelectorAll("textarea")].map((e) => e.value),
        [...panel.querySelectorAll("input[type=checkbox]")].filter((e) => !e.closest(".source")).map((e) => e.checked),
        [...panel.querySelectorAll(".requirement, .question, .document, .history")].map((e) => {
          const copy = e.cloneNode(true);
          copy.querySelectorAll(".quote-action").forEach((x) => x.remove());
          return copy.textContent;
        }),
      ];`);
  }
  return seen;
}

/** Records a decision with the form of one question. */
async function decide(p, topic, outcome, words, { items, condition } = {}) {
  await p.click(`Record a decision for ${topic}`);
  await fillDecision(p, topic, outcome, words, { items, condition });
}

async function fillDecision(p, topic, outcome, words, { items, condition } = {}) {
  const choices = (what) => p.run(`
    return [...document.querySelectorAll("#topic-${topic} .choice")]
      .filter((e) => e.querySelector("input").type === arguments[0])
      .map((e) => [e.querySelector("strong").textContent, e.querySelector("input")])`, what);
  for (const [id, box] of await choices("checkbox")) {
    if (items && id.startsWith("REQ") && !items.includes(id)) await p.clickElement(box);
  }
  const radio = (await choices("radio")).find(([title]) => title === outcome);
  await p.clickElement(radio[1]);
  if (condition) await p.type(`#${topic}-condition`, condition);
  await p.type(`#${topic}-text`, words);
  await p.clickCss(`#topic-${topic} form button[type=submit]`);
}

async function saveProject(p) {
  await p.click("Save project");
  return p.download("Download project file");
}

/** The saved example from first click to a fully addressed project, with the API unreachable. */
async function workflow({ p, ok, server, external }) {
  await p.open(server.url);
  if (!external) ok(await p.until(`return /not responding/.test(document.body.textContent)`), "the page says the API is unreachable");
  await p.click("Explore the saved example");
  await p.until(RESULTS);
  ok((await label(p)) === LABEL, "the example opens with its label", await label(p));
  const findings = await aiFindings(p);
  ok(findings.length === 8, "it has eight requirements", findings.length);
  const quotes = await p.run(`return document.querySelectorAll(".quotes button").length`);
  let exact = 0;
  for (let i = 0; i < quotes; i += 1) {
    const button = await p.run(`return document.querySelectorAll(".quotes button")[arguments[0]]`, i);
    await p.clickElement(button);
    exact += await p.run(`
      const marked = [...document.querySelectorAll("mark")].map((e) => e.textContent).join("");
      return marked !== "" && marked === document.querySelector(".requirement.active [aria-pressed=true] q").textContent ? 1 : 0`);
  }
  ok(quotes === 6 && exact === quotes, "every quote highlights exactly its words in the request", [exact, quotes]);

  await p.goTo("questions");
  ok((await open(p)) === "Still to decide: REQ-002, REQ-003, REQ-004, REQ-005, REQ-007, REQ-008", "six items start open", await open(p));
  await p.click("Edit question Q-004");
  await p.type("#Q-004-wording", "When exactly do you need the app?");
  ok((await p.run(`return document.querySelector(".message-text").textContent`)).includes("When exactly do you need the app?"), "the client message uses the edited question");
  for (const topic of ["Q-001", "Q-002", "Q-003"]) await p.click(`Add the made-up sample reply to ${topic}`);
  await decide(p, "Q-001", "Required", "The app works offline and syncs later.", { items: ["REQ-002"] });
  await decide(p, "Q-001", "Excluded", "Live-only data with nothing stored on the phone.");
  await decide(p, "Q-002", "Conditional", "Everything is on one screen.", { condition: "if the workout history still fits" });
  await decide(p, "Q-003", "Still open", "The client is asking the trainers.");
  ok((await open(p)) === "Still to decide: REQ-007, REQ-008", "a reply that settles nothing stays open", await open(p));

  await p.goTo("checklist");
  await p.clickCss(".tick input");
  await p.click("Add a line to Added by you");
  await p.keys("Hand over the source code");
  await p.goTo("brief");
  await p.type(".line textarea", "My own wording of the first line");
  const brief = await p.download("Download .md");
  ok(brief.text.split("\n")[2].startsWith(`**${LABEL}.**`), "the exported brief starts with the label", brief.text.slice(0, 200));
  ok(/not verified/.test(brief.text) && /made-up sample/.test(brief.text), "the export says what is unverified and made up");
  ok(brief.text.includes("My own wording of the first line") && brief.text.includes("if the workout history still fits"), "the export has the edit and the condition");

  const before = await everything(p);
  const partly = await saveProject(p);
  ok(JSON.parse(partly.text).warning.includes("client's original request"), "the project file carries its warning");
  await p.open(server.url);
  ok((await label(p)) === null, "a reload forgets the project");
  await p.openProject(partly.text);
  await p.until(RESULTS);
  ok((await label(p)) === REOPENED, "a reopened file says what it is", await label(p));
  ok(same(await everything(p), before), "the reopened project is identical in all four parts");

  await p.goTo("questions");
  await p.click("Add a client reply to Q-003");
  await p.keys("The trainers say both, so iPhone and Android please.");
  await p.click("Edit DEC-004");
  await fillDecision(p, "Q-003", "Required", "iPhone and Android.");
  await p.click("Add the made-up sample reply to Q-004");
  await decide(p, "Q-004", "Required", "Delivered by 1 June.");
  ok(/None left without a recorded outcome\. This does not prove/.test(await open(p)), "with every item addressed, the page still says that this proves nothing", await open(p));
  const full = await everything(p);
  ok(same(await aiFindings(p), findings), "the AI findings are the same as at the start");
  const complete = await saveProject(p);
  await p.open(server.url);
  await p.openProject(complete.text);
  await p.until(RESULTS);
  ok(same(await everything(p), full), "the fully addressed project reopens identical");
  await p.goTo("questions");
  await p.click("Reopen DEC-001");
  ok((await open(p)) === "Still to decide: REQ-002", "a decision can be reopened after that", await open(p));

  if (!external) ok(server.state.analyses === 0, "no analysis request was sent", server.state.analyses);
  const stored = await p.run(`
    return Promise.all([indexedDB.databases(), caches.keys().catch(() => [])]).then(([a, b]) =>
      [localStorage.length, sessionStorage.length, document.cookie, a.length, b.length].join())`);
  ok(stored === "0,0,,0,0", "nothing is stored in the browser", stored);
  const origins = await p.run(`return [...new Set(performance.getEntriesByType("resource").map((e) => new URL(e.name).origin))]`);
  ok(origins.every((o) => `${o}/` === server.url), "the page loads nothing from elsewhere", origins);
}

/** Files that must be refused, hostile text, and replacing unsaved work. */
async function files({ p, ok, server }) {
  await p.open(server.url);
  for (const name of ["partially-resolved.json", "fully-addressed.json"]) {
    await p.open(server.url);
    await p.openProject(sample(name));
    await p.until(RESULTS);
    ok((await label(p)) === REOPENED, `the published sample ${name} opens with its label`);
  }
  await p.goTo("questions");
  await p.click("Reopen DEC-001");
  const mine = await everything(p);
  ok(await p.run(`const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented`), "leaving with unsaved work asks the browser to warn");

  const good = sample("partially-resolved.json");
  const change = (edit) => {
    const project = JSON.parse(good);
    edit(project);
    return JSON.stringify(project);
  };
  const refused = {
    "broken JSON": good.slice(0, -90),
    "an empty file": " ",
    "JSON of something else": `{"hello":"world"}`,
    "version 0": change((j) => (j.version = 0)),
    "version 2": change((j) => (j.version = 2)),
    "no version": change((j) => delete j.version),
    "a shifted quote": change((j) => (j.analysis.requirements[0].evidence[0].start += 1)),
    "an unknown requirement": change((j) => (j.work.reviewed = ["REQ-099"])),
    "an unknown field": change((j) => (j.work.surprise = true)),
    "a __proto__ field": good.replace('"work": {', '"work": {"__proto__":{"x":1},'),
    "more than 2 MB": " ".repeat(2 * 1024 * 1024 + 1),
  };
  for (const [name, content] of Object.entries(refused)) {
    await p.openProject(content);
    await p.until(`return !!document.querySelector(".notice.error")`, `refusal of ${name}`);
    const message = await p.run(`return document.querySelector(".notice.error").textContent`);
    ok(/was not opened/.test(message) && /has not changed/.test(message), `refused: ${name}`, message);
  }
  ok(same(await everything(p), mine), "no refused file changed the open work");

  await p.openProject(good);
  const question = await p.dialog(false);
  ok(/unsaved replies, decisions/.test(question ?? ""), "a good file asks before it replaces unsaved work", question);
  ok(same(await everything(p), mine), "cancelling keeps the work");
  await p.openProject(good);
  await p.dialog(true);
  await p.until(`return !document.querySelector(".notice.error")`);
  ok(!same(await everything(p), mine), "accepting replaces it");

  const markup = `<img src="/evil" onerror="window.pwned=1"><svg onload="window.pwned=1">[a](javascript:window.pwned=1)`;
  await p.open(server.url);
  await p.openProject(change((j) => {
    j.analysis.requirements[0].reason = markup;
    j.work.replies[0].text = markup;
  }));
  await p.until(RESULTS);
  const shown = await everything(p);
  ok(JSON.stringify(shown).includes("window.pwned=1"), "markup in a file is shown as text");
  ok(await p.run(`return window.pwned === undefined && !document.querySelector("main img") && ({}).x === undefined`), "and does not run or load anything");
  ok(/calls itself/.test(await p.run(`return document.querySelector(".results").textContent`)), "a changed analysis that claims to be the example is exposed");
}

/** Answers of the API, scripted. None of this is Gemini output. */
async function api({ p, ok, server }) {
  const submit = async (mode) => {
    server.state.mode = mode;
    await p.clickCss("#consent");
    await p.clickCss(".request-form button[type=submit], form button[type=submit]");
  };
  const failed = () => p.until(`return document.querySelector(".notice.error")?.textContent`);
  await openExample(p, server);
  await p.click("Edit request");
  ok(!(await p.run(`return document.querySelector("#consent").checked`)), "consent is not ticked for the user");
  await submit("error");
  ok(/still the saved example/.test(await failed()) && (await label(p)) === LABEL, "a failed analysis does not pass the example off as its result");
  ok(server.state.analyses === 1, "a failed analysis is not repeated by itself", server.state.analyses);

  for (const mode of ["complete", "partial"]) {
    await p.open(server.url);
    await p.type("#request", server.fixture(mode).original_text);
    await submit(mode);
    await p.until(RESULTS);
    ok((await label(p)) === null, `a ${mode} answer carries no saved label`);
    const shown = await everything(p);
    ok(shown.requirements[2].length === server.fixture(mode).requirements.length, `a ${mode} answer shows every requirement`, shown.requirements[2].length);
  }
  await p.open(server.url);
  await p.type("#request", "Hello there");
  await submit("empty");
  await failed();
  ok(!(await p.run(RESULTS)), "an answer without requirements shows an error and no results");
}

/** The main path without a single click. */
async function keyboard({ p, ok, server }) {
  const NAME = `
    const e = document.activeElement;
    const own = e.getAttribute("aria-label") ?? (e.labels?.[0] ?? e).textContent;
    return own.trim().replace(/\\s+/g, " ")`;
  let invisible = [];
  const tabTo = async (wanted, key = Key.TAB) => {
    for (let i = 0; i < 90; i += 1) {
      await p.keys(key);
      // Past the last control the focus is in the browser's own bars, where the keys sent here do not count.
      if (!(await p.run(`return document.hasFocus()`))) throw new Error(`Tab left the page before ${wanted}`);
      const name = await p.run(NAME);
      const visible = await p.run(`
        const e = document.activeElement;
        if (e === document.body) return true;
        const target = e.matches("input[type=file]") ? e.closest("label") ?? e : e;
        const r = target.getBoundingClientRect(), s = getComputedStyle(e);
        const at = document.elementFromPoint(r.left + r.width / 2, Math.min(Math.max(r.top, 0) + Math.min(r.height, innerHeight) / 2, innerHeight - 1));
        const ring = [s, getComputedStyle(e, "::after")].some((x) => x.outlineStyle !== "none" || x.boxShadow !== "none");
        return ring && !!at && (target.contains(at) || at.contains(target) || !!at.closest("label")?.contains(e))`);
      if (!visible) invisible.push(name.slice(0, 50));
      if (typeof wanted === "string" ? name === wanted : wanted.test(name)) return;
    }
    throw new Error(`Tab never reached ${wanted}`);
  };
  await p.open(server.url);
  await tabTo("Explore the saved example");
  await p.keys(Key.ENTER);
  await p.until(RESULTS);
  ok(true, "Enter opens the example");

  await tabTo(/We want a mobile app for our gym members/);
  await p.keys(Key.ENTER);
  ok((await p.run(`return [...document.querySelectorAll("mark")].map((e) => e.textContent).join("")`)).startsWith("We want a mobile app"), "Enter on a quote highlights it");

  await p.run(`document.querySelector("#tab-understand").focus()`);
  await p.keys(Key.ARROW_RIGHT);
  await p.until(`return document.querySelector("#tab-decide").getAttribute("aria-selected") === "true"`);
  ok(true, "the arrow keys move between the steps");
  await tabTo("Add the made-up sample reply to Q-004");
  await p.keys(Key.ENTER);
  await tabTo("Record a decision for Q-004");
  await p.keys(Key.ENTER);
  ok(await p.run(`return !!document.activeElement.closest("form.decision-form")`), "opening the form moves the focus into it");
  await tabTo(/^Required/);
  await p.keys(Key.SPACE);
  await p.keys(Key.ARROW_DOWN);
  await p.keys(Key.ARROW_UP);
  ok(await p.run(`return document.activeElement.checked`), "Space and the arrow keys choose an outcome");
  await tabTo(/^Your reading/);
  await p.keys("Delivered by 1 June.");
  await tabTo("Record decision");
  await p.keys(Key.ENTER);
  ok((await open(p)) === "Still to decide: REQ-002, REQ-003, REQ-004, REQ-005, REQ-007", "Enter records the decision", await open(p));
  ok(await p.run(`return document.activeElement !== document.body`), "the focus is not lost afterwards");

  await p.run(`document.querySelector("#tab-decide").focus()`);
  await p.keys(Key.ARROW_RIGHT);
  await p.until(`return document.querySelector("#tab-deliver").getAttribute("aria-selected") === "true"`);
  await tabTo("Remove: Unclear: The mobile app works fully offline.");
  await p.keys(Key.ENTER);
  await sleep(100);
  ok((await p.run(NAME)).startsWith("Remove: Unclear: All workout data"), "removing a line moves the focus to the next one", await p.run(NAME));
  await p.run(`document.querySelector("#tab-deliver").focus()`);
  await tabTo("Save project", Key.chord(Key.SHIFT, Key.TAB));
  await p.keys(Key.ENTER);
  ok(await p.run(`return document.activeElement.classList.contains("save-project")`), "the save warning takes the focus");
  await tabTo("Cancel");
  await p.keys(Key.ENTER);
  ok(await p.hasButton("Save project"), "and can be cancelled");
  ok(!invisible.length, "every focused control was visible, with a focus mark", [...new Set(invisible)]);
}

/** All four parts at five window sizes. */
async function layout({ p, ok, server }) {
  await p.size(1440, 900);
  await p.open(server.url);
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
    await p.size(width, height);
    await p.open(server.url);
    ok((await p.run(`return innerWidth`)) === width, `the window is really ${width} wide`);
    await audit(p, ok, `${width} start`);
    await p.openProject(sample("partially-resolved.json"));
    await p.until(RESULTS);
    for (const part of PARTS) {
      await p.goTo(part);
      await audit(p, ok, `${width} ${part}`);
    }
    const covered = await p.run(`
      scrollTo(0, document.documentElement.scrollHeight);
      const r = document.querySelector(".origin-bar").getBoundingClientRect();
      const top = document.elementFromPoint(innerWidth / 2, r.top + r.height / 2);
      return r.top < 0 || !top?.closest(".origin-bar")`);
    ok(!covered, `${width}: the label stays visible at the end of the page`);
  }
}

/** Real PDFs, read back with pdftotext. */
async function print({ p, ok, skip, server, browser, output }) {
  const LOOK = {
    brief: ["Project brief", "Open decisions", "Not included", "if the workout history still fits", "We want a mobile app for our gym members to track workouts"],
    checklist: ["Required", "Conditional", "Hand over the source code"],
  };
  for (const name of ["partially-resolved", "fully-addressed"]) {
    await p.open(server.url);
    await p.openProject(sample(`${name}.json`));
    await p.until(RESULTS);
    for (const part of ["brief", "checklist"]) {
      await p.goTo(part);
      const file = path.join(output, `${browser}-${name}-${part}.pdf`);
      fs.writeFileSync(file, Buffer.from(await p.driver.printPage({ width: 21, height: 29.7 }), "base64"));
      let printed;
      try {
        printed = execFileSync("pdftotext", ["-layout", "-enc", "UTF-8", file, "-"], { encoding: "utf8" });
      } catch {
        skip(`${file}: text not read, because pdftotext is not installed`);
        continue;
      }
      const words = printed.replace(/\s+/g, " ").replaceAll("ﬀ", "ff").replaceAll("ﬁ", "fi").replaceAll("ﬄ", "ffl");
      const pages = printed.split("\f").length - 1;
      const about = `${name} ${part}`;
      ok(words.includes(LABEL), `${about}: has the label`);
      ok(/made-up sample/.test(words) && /not verified/.test(words), `${about}: says what is made up and unverified`);
      const missing = LOOK[part].filter((w) => !words.includes(w));
      ok(!missing.length, `${about}: its text can be read and copied`, missing);
      ok(!/Download \.md|Save project/.test(words), `${about}: has no buttons`);
      const labelled = printed.split("\f").slice(0, pages).filter((t) => t.includes(LABEL)).length;
      if (browser === "chrome") ok(labelled === pages, `${about}: the label is on every page`, [labelled, pages]);
      else skip(`${about}: Firefox prints the label on ${labelled} of ${pages} pages, because it does not support page margin text`);
    }
  }
}

export const CHECKS = { workflow, files, api, keyboard, layout, print };
