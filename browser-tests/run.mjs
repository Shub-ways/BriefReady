// npm test                         all checks in Chrome and Firefox against frontend/dist
// npm test -- firefox print        one browser, one check
// npm test -- http://127.0.0.1:10000/   the saved-example workflow against a running app
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { openBrowser } from "./browser.mjs";
import { CHECKS } from "./checks.mjs";
import { fixture, startServer } from "./server.mjs";

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http"));
const pick = (all) => (all.some((a) => args.includes(a)) ? all.filter((a) => args.includes(a)) : all);
const browsers = pick(["chrome", "firefox"]);
const checks = url ? ["workflow"] : pick(Object.keys(CHECKS));
const unknown = args.filter((a) => a !== url && !browsers.includes(a) && !checks.includes(a));
if (unknown.length) throw new Error(`Unknown: ${unknown.join(", ")}`);

const output = fileURLToPath(new URL("results/", import.meta.url));
fs.mkdirSync(output, { recursive: true });
let passed = 0;
let skipped = 0;
const failures = [];

async function run(browser, check) {
  const lines = [];
  const ok = (good, message, detail) => {
    if (good) passed += 1;
    else failures.push(`${browser} ${check}: ${message} ${JSON.stringify(detail ?? "").slice(0, 600)}`);
    lines.push(`  ${good ? "ok  " : "FAIL"} ${message}`);
  };
  const skip = (message) => {
    skipped += 1;
    lines.push(`  note ${message}`);
  };
  const started = Date.now();
  const server = url
    ? { url: new URL("/", url).href, state: {}, close() {} }
    : { ...(await startServer("blocked")), fixture };
  let p;
  let version = "";
  try {
    p = await openBrowser(browser);
    version = (await p.driver.getCapabilities()).getBrowserVersion();
    await CHECKS[check]({ p, ok, skip, server, browser, output, external: !!url });
  } catch (error) {
    ok(false, `stopped early: ${error.message.split("\n")[0]}`);
  } finally {
    await p?.close().catch((error) => lines.push(`  note closing the browser: ${error.message.split("\n")[0]}`));
    server.close();
  }
  console.log(`${browser} ${version} ${check} (${((Date.now() - started) / 1000).toFixed(0)} s)\n${lines.join("\n")}`);
}

// Three browsers at a time: more can fill the memory, and slow starts then look like failures.
const queue = checks.flatMap((check) => browsers.map((browser) => [browser, check]));
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run(...next);
  }),
);
console.log(`\n${passed} passed, ${failures.length} failed, ${skipped} notes`);
for (const failure of failures) console.log(`FAIL ${failure}`);
process.exit(failures.length ? 1 : 0);
