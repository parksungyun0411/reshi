import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimit, hasAccess, readBody, takeRateLimit } from "../guard";

const request = (headers?: HeadersInit) => new Request("http://localhost/", { method: "POST", headers });
const from = (ip: string) => request({ "x-forwarded-for": ip });

beforeEach(() => clearRateLimit());
afterEach(() => vi.unstubAllEnvs());

describe("takeRateLimit", () => {
  it("allows the configured number of requests per IP, then reports the wait", () => {
    vi.stubEnv("ANALYZE_RATE_LIMIT", "2");
    expect(takeRateLimit(from("192.0.2.1"), 0)).toBeNull();
    expect(takeRateLimit(from("192.0.2.1"), 1000)).toBeNull();
    expect(takeRateLimit(from("192.0.2.1"), 60_000)).toBe(540);
    expect(takeRateLimit(from("192.0.2.2"), 60_000)).toBeNull();
  });

  it("starts over when the window ends", () => {
    vi.stubEnv("ANALYZE_RATE_LIMIT", "1");
    expect(takeRateLimit(from("192.0.2.1"), 0)).toBeNull();
    expect(takeRateLimit(from("192.0.2.1"), 599_999)).toBe(1);
    expect(takeRateLimit(from("192.0.2.1"), 600_000)).toBeNull();
  });

  it("uses the address added by the nearest proxy, not the one the caller sent", () => {
    vi.stubEnv("ANALYZE_RATE_LIMIT", "1");
    expect(takeRateLimit(from("198.51.100.1, 192.0.2.1"), 0)).toBeNull();
    expect(takeRateLimit(from("198.51.100.2, 192.0.2.1"), 0)).toBe(600);
  });

  it("forgets the oldest IP, not every count, when it tracks too many", () => {
    vi.stubEnv("ANALYZE_RATE_LIMIT", "1");
    for (let i = 0; i < 9_999; i++) takeRateLimit(from(`old-${i}`), 0);
    expect(takeRateLimit(from("192.0.2.1"), 1000)).toBeNull();
    for (let i = 0; i < 100; i++) takeRateLimit(from(`new-${i}`), 2000);
    expect(takeRateLimit(from("192.0.2.1"), 3000)).toBe(598);
    expect(takeRateLimit(from("old-100"), 3000)).toBe(597);
    expect(takeRateLimit(from("old-0"), 3000)).toBeNull();
  });

  it.each(["", "abc", "0", "-5"])("falls back to 30 requests when the setting is %j", (value) => {
    vi.stubEnv("ANALYZE_RATE_LIMIT", value);
    for (let i = 0; i < 30; i++) expect(takeRateLimit(request(), 0)).toBeNull();
    expect(takeRateLimit(request(), 0)).toBe(600);
  });
});

describe("hasAccess", () => {
  it("is open when no code is configured", () => {
    vi.stubEnv("ANALYZE_ACCESS_CODE", "");
    expect(hasAccess(request())).toBe(true);
  });

  it("compares the header with the configured code", () => {
    vi.stubEnv("ANALYZE_ACCESS_CODE", "여행 코드 7");
    expect(hasAccess(request())).toBe(false);
    expect(hasAccess(request({ "x-access-code": "wrong" }))).toBe(false);
    expect(hasAccess(request({ "x-access-code": encodeURIComponent("여행 코드 7") }))).toBe(true);
  });
});

describe("readBody", () => {
  const post = (body: BodyInit, headers?: HeadersInit) =>
    new Request("http://localhost/", { method: "POST", body, headers, duplex: "half" } as RequestInit);

  it("returns the whole body up to the limit", async () => {
    expect(await readBody(post("abc"), 3)).toEqual(new TextEncoder().encode("abc"));
  });

  it("refuses by content-length without reading", async () => {
    const big = post("abc", { "content-length": "100" });
    expect(await readBody(big, 50)).toBeNull();
    expect(big.bodyUsed).toBe(false);
  });

  it("stops a body without content-length as soon as it passes the limit", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(10));
      },
    });
    expect(await readBody(post(endless), 25)).toBeNull();
    expect(sent).toBeLessThan(6);
  });
});
