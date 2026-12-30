import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimit } from "@/lib/api/guard";
import { clearTranslationCache } from "@/lib/translate/provider";
import { POST } from "../route";

function analyze(file: File | null, headers?: HeadersInit) {
  const body = new FormData();
  if (file) body.append("image", file);
  return POST(new Request("http://localhost/api/receipts/analyze", { method: "POST", body, headers }));
}

const jpeg = (content = "photo") => new File([content], "receipt.jpg", { type: "image/jpeg" });

beforeEach(() => {
  clearTranslationCache();
  clearRateLimit();
  vi.stubEnv("OCR_PROVIDER", "mock");
  vi.stubEnv("TRANSLATE_PROVIDER", "mock");
  vi.stubEnv("GOOGLE_CLOUD_API_KEY", "");
  vi.stubEnv("ANALYZE_ACCESS_CODE", "");
  vi.stubEnv("ANALYZE_RATE_LIMIT", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/receipts/analyze in mock mode", () => {
  it("returns the chosen sample parsed and translated", async () => {
    const response = await analyze(jpeg(), { "x-mock-fixture": "family-mart" });
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.parsed.totals.total).toBe(829);
    expect(Object.keys(json.translated)).toContain(json.parsed.items[0].name);
    expect(json.provider).toEqual({ ocr: "mock", translate: "mock" });
  });

  it.each(["nope", "toString"])("uses the default sample for the unknown name %j", async (name) => {
    const { parsed } = await (await analyze(jpeg(), { "x-mock-fixture": name })).json();
    expect(parsed).toEqual((await (await analyze(jpeg())).json()).parsed);
    expect(parsed.items.length).toBeGreaterThan(0);
  });

  it.each([
    ["no image", null, 400],
    ["an empty file", jpeg(""), 400],
    ["HEIC", new File(["x"], "a.heic", { type: "image/heic" }), 415],
    ["a PDF", new File(["x"], "a.pdf", { type: "application/pdf" }), 415],
    ["a file over 8MB", jpeg("x".repeat(8 * 1024 * 1024 + 1)), 413],
  ])("rejects %s", async (_name, file, status) => {
    const response = await analyze(file);
    expect(response.status).toBe(status);
    expect((await response.json()).error).toEqual(expect.any(String));
  });
});

describe("POST /api/receipts/analyze protection", () => {
  it("asks for the access code when one is configured", async () => {
    vi.stubEnv("ANALYZE_ACCESS_CODE", "trip-code");
    expect((await analyze(jpeg())).status).toBe(401);
    expect((await analyze(jpeg(), { "x-access-code": "wrong" })).status).toBe(401);
    expect((await analyze(jpeg(), { "x-access-code": "trip-code" })).status).toBe(200);
  });

  it("limits requests per IP, counting wrong codes too", async () => {
    vi.stubEnv("ANALYZE_ACCESS_CODE", "trip-code");
    vi.stubEnv("ANALYZE_RATE_LIMIT", "2");
    const ip = { "x-forwarded-for": "192.0.2.1" };
    expect((await analyze(jpeg(), { ...ip, "x-access-code": "a" })).status).toBe(401);
    expect((await analyze(jpeg(), { ...ip, "x-access-code": "b" })).status).toBe(401);
    const limited = await analyze(jpeg(), { ...ip, "x-access-code": "trip-code" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("never reaches Google without the code", async () => {
    vi.stubEnv("OCR_PROVIDER", "google");
    vi.stubEnv("GOOGLE_CLOUD_API_KEY", "test-key");
    vi.stubEnv("ANALYZE_ACCESS_CODE", "trip-code");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await analyze(jpeg())).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a body far over the limit before parsing it", async () => {
    expect((await analyze(jpeg("x".repeat(9 * 1024 * 1024)))).status).toBe(413);
  });
});

describe("POST /api/receipts/analyze with the Google providers", () => {
  beforeEach(() => {
    vi.stubEnv("OCR_PROVIDER", "google");
    vi.stubEnv("TRANSLATE_PROVIDER", "google");
  });

  /** One Vision word per receipt line. */
  const visionBody = (lines: string[]) => ({
    responses: [
      {
        fullTextAnnotation: {
          pages: [
            {
              blocks: lines.map((text, i) => ({
                paragraphs: [
                  {
                    words: [
                      {
                        boundingBox: {
                          vertices: [
                            { x: 0, y: i * 40 },
                            { x: 200, y: i * 40 },
                            { x: 200, y: i * 40 + 20 },
                            { x: 0, y: i * 40 + 20 },
                          ],
                        },
                        symbols: [...text].map((ch) => ({ text: ch })),
                      },
                    ],
                  },
                ],
              })),
            },
          ],
        },
      },
    ],
  });

  function stubGoogle(vision: Response, translation?: Response) {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.startsWith("https://vision.googleapis.com/")) return vision;
      if (translation) return translation;
      const { q } = JSON.parse(String(init.body)) as { q: string[] };
      return Response.json({ data: { translations: q.map((text) => ({ translatedText: `ko:${text}` })) } });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("fails with 500 when the key is missing", async () => {
    const response = await analyze(jpeg());
    expect(response.status).toBe(500);
    expect((await response.json()).error).toContain("GOOGLE_CLOUD_API_KEY");
  });

  it("sends the photo to Vision, then the unknown texts to Translation", async () => {
    vi.stubEnv("GOOGLE_CLOUD_API_KEY", "test-key");
    const fetchMock = stubGoogle(Response.json(visionBody(["謎の店", "2026年5月3日", "謎の商品 ¥300", "合計 ¥300"])));
    const response = await analyze(jpeg());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.parsed).toMatchObject({ purchasedAt: "2026-05-03", totals: { total: 300 } });
    expect(json.translated).toEqual({ 謎の店: "ko:謎の店", 謎の商品: "ko:謎の商品" });
    const [visionUrl, visionInit] = fetchMock.mock.calls[0];
    expect(visionUrl).toContain("key=test-key");
    expect(JSON.parse(String(visionInit.body)).requests[0].image.content).toBe(btoa("photo"));
  });

  it("keeps the recognized receipt when only the translation fails", async () => {
    vi.stubEnv("GOOGLE_CLOUD_API_KEY", "test-key");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    stubGoogle(
      Response.json(visionBody(["謎の店", "2026年5月3日", "謎の商品 ¥300", "合計 ¥300"])),
      Response.json({ error: { message: "quota exceeded" } }, { status: 429 }),
    );
    const response = await analyze(jpeg());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.parsed.totals.total).toBe(300);
    expect(json.translated).toEqual({});
    expect(json.parsed.warnings).toContainEqual(expect.stringContaining("번역하지 못해"));
    expect(String(log.mock.calls[0])).toContain("quota exceeded");
    log.mockRestore();
  });

  it("answers 502 with Google's message when Vision refuses", async () => {
    vi.stubEnv("GOOGLE_CLOUD_API_KEY", "test-key");
    stubGoogle(Response.json({ error: { message: "API key not valid" } }, { status: 400 }));
    const response = await analyze(jpeg());
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("API key not valid");
  });
});
