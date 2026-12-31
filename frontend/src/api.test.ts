import { afterEach, expect, test, vi } from "vitest";
import { fetchHealth } from "./api";

const signal = new AbortController().signal;
const healthy = { status: "ok", service: "briefready-api", version: "0.1.0" };

function stubFetch(implementation: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(implementation));
}

afterEach(() => vi.unstubAllGlobals());

test("returns a valid health response", async () => {
  stubFetch(async () => Response.json(healthy));
  await expect(fetchHealth(signal)).resolves.toEqual(healthy);
});

test("reports a network failure", async () => {
  stubFetch(async () => Promise.reject(new TypeError("fetch failed")));
  await expect(fetchHealth(signal)).rejects.toThrow("no response");
});

test("reports an HTTP error", async () => {
  stubFetch(async () => new Response("", { status: 502 }));
  await expect(fetchHealth(signal)).rejects.toThrow("HTTP 502");
});

test.each([
  ["HTML", () => new Response("<!doctype html>")],
  ["another service", () => Response.json({ status: "ok" })],
])("does not treat a 200 from %s as connected", async (_, makeResponse) => {
  stubFetch(async () => makeResponse());
  await expect(fetchHealth(signal)).rejects.toThrow("unexpected response");
});
