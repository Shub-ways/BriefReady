// Serves the production build with the headers of backend/app/web.py and scripted API answers.
// Nothing here contacts Gemini or any other service.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = path.join(ROOT, "frontend", "dist");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

/** Scripted results, made by the real pipeline from scripted model output. Not Gemini output. */
export const fixture = (name) => JSON.parse(read("frontend", "src", "test", `${name}.fixture.json`));

/** The policy is read from the backend, so that the tests use the real one. */
function contentSecurityPolicy() {
  const source = read("backend", "app", "web.py").match(/"Content-Security-Policy": \(([\s\S]*?)\n {4}\)/);
  return [...source[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

/** mode: "blocked" drops every API connection, else "complete", "partial", "error" or "empty". */
export async function startServer(mode) {
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    throw new Error("There is no build. Run `npm ci` and `npm run build` in frontend first.");
  }
  const state = { mode, analyses: 0 };
  const csp = contentSecurityPolicy();
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const json = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (pathname.startsWith("/api/")) {
      if (pathname === "/api/analyze") state.analyses += 1;
      if (state.mode === "blocked") return request.socket.destroy();
      if (pathname === "/api/health") return json(200, { status: "ok", service: "briefready-api", version: "test" });
      if (pathname !== "/api/analyze") return json(404, {});
      request.resume();
      return request.on("end", () => {
        const failure = {
          error: [502, "PROVIDER_UNAVAILABLE", true],
          empty: [422, "NO_REQUIREMENTS_FOUND", false],
        }[state.mode];
        if (!failure) return json(200, fixture(state.mode));
        const [status, code, retryable] = failure;
        json(status, { error: { code, message: "scripted", retryable } });
      });
    }
    const file = path.join(DIST, pathname === "/" ? "index.html" : path.normalize(pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file)) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, {
      "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "content-security-policy": csp,
      "cache-control": "no-store",
    });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    state,
    close: () => server.closeAllConnections() ?? server.close(),
  };
}
