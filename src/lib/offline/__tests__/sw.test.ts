import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

const ORIGIN = "https://reshi.test";
const SOURCE = readFileSync("public/sw.js", "utf8");
const path = (request: Request | string) => new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname;

/** The parts of the Cache API that sw.js uses, keyed by path. */
class FakeCache {
  entries = new Map<string, Response>();
  async match(key: string) {
    return this.entries.get(path(key))?.clone();
  }
  async put(key: string, response: Response) {
    this.entries.set(path(key), response);
  }
  async add(key: string) {
    const response = await network(key);
    if (!response.ok) throw new Error(`${key}: ${response.status}`);
    this.entries.set(path(key), response);
  }
  async addAll(keys: string[]) {
    for (const key of keys) await this.add(key);
  }
  async keys() {
    return [...this.entries.keys()].map((key) => new Request(ORIGIN + key));
  }
  async delete(request: Request) {
    return this.entries.delete(path(request));
  }
}

let online: boolean;
let build: string;
let cache: FakeCache;
let listeners: Record<string, (event: unknown) => void>;

/** Server double: every page names its own path and one script of the current build. */
async function network(request: Request | string): Promise<Response> {
  if (!online) throw new TypeError("Failed to fetch");
  const pathname = path(request);
  if (pathname.startsWith("/_next/static/") || /\.\w+$/.test(pathname)) return new Response(`file ${pathname}`);
  return new Response(`<html>${pathname}<script src="/_next/static/chunks/${build}.js"></script></html>`);
}

async function dispatch(type: string, data?: unknown) {
  let done: Promise<unknown> | undefined;
  listeners[type]({ data, waitUntil: (promise: Promise<unknown>) => (done = promise) });
  await done;
}

/** Undefined when the worker leaves the request to the browser. */
async function request(pathname: string, init: { mode?: string; method?: string } = {}) {
  let answer: Promise<Response> | undefined;
  listeners.fetch({
    request: { url: ORIGIN + pathname, method: init.method ?? "GET", mode: init.mode ?? "navigate" },
    respondWith: (response: Promise<Response>) => (answer = response),
  });
  return answer && (await answer).text();
}

beforeEach(async () => {
  online = true;
  build = "build1";
  cache = new FakeCache();
  listeners = {};
  runInContext(
    SOURCE,
    createContext({
      self: {
        location: { origin: ORIGIN },
        skipWaiting: async () => undefined,
        clients: { claim: async () => undefined },
        addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
      },
      caches: { open: async () => cache },
      fetch: (input: Request | string) => network(input),
      Response,
      URL,
    }),
  );
  await dispatch("install");
});

describe("service worker", () => {
  it("serves pages that were never opened before, with the requested id", async () => {
    online = false;
    expect(await request("/")).toContain("<html>/<script");
    expect(await request("/trips/abc-123")).toContain("<html>/trips/abc-123<script");
    expect(await request("/trips/abc-123/stats")).toContain("<html>/trips/abc-123/stats<script");
    expect(await request("/receipts/0f0f/edit")).toContain("<html>/receipts/0f0f/edit<script");
  });

  it("prefers the network while online", async () => {
    build = "build2";
    expect(await request("/trips/abc")).toContain("build2");
  });

  it("fails like the browser would for unknown pages and unsafe ids", async () => {
    online = false;
    await expect(request("/nope")).rejects.toThrow("Failed to fetch");
    await expect(request("/trips/a'b")).rejects.toThrow("Failed to fetch");
  });

  it("serves the build's files from the cache", async () => {
    online = false;
    expect(await request("/_next/static/chunks/build1.js", { mode: "no-cors" })).toBe("file /_next/static/chunks/build1.js");
    expect(await request("/icon-192.png", { mode: "no-cors" })).toBe("file /icon-192.png");
  });

  it("leaves API calls and uploads alone", async () => {
    expect(await request("/api/fx", { mode: "cors" })).toBeUndefined();
    expect(await request("/api/receipts/analyze", { mode: "cors", method: "POST" })).toBeUndefined();
  });

  it("replaces the cached build on refresh and keeps it when the refresh fails", async () => {
    build = "build2";
    await dispatch("message", "refresh");
    expect(cache.entries.has("/_next/static/chunks/build1.js")).toBe(false);
    expect(cache.entries.has("/_next/static/chunks/build2.js")).toBe(true);

    online = false;
    await dispatch("message", "refresh");
    expect(await request("/trips/abc")).toContain("build2");
  });
});
