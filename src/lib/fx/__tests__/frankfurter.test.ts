import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJpyKrwRate, referenceRateDate } from "../frankfurter";

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (url: string) => {
    void url;
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

const RESPONSE = { amount: 100, base: "JPY", date: "2024-05-03", rates: { KRW: 887.04 } };

describe("fetchJpyKrwRate", () => {
  it("asks for the won value of 100 yen and returns the date the rate is for", async () => {
    const fetchMock = stubFetch(RESPONSE);
    // 2024-05-05 is a Sunday, so the service answers with Friday's rate
    expect(await fetchJpyKrwRate("2024-05-05")).toEqual({ krwPer100Jpy: 887.04, date: "2024-05-03" });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.frankfurter.dev/v1/2024-05-05?base=JPY&symbols=KRW&amount=100",
    );
  });

  it("uses the latest rate without a date", async () => {
    const fetchMock = stubFetch(RESPONSE);
    await fetchJpyKrwRate();
    expect(fetchMock.mock.calls[0][0]).toContain("/latest?");
  });

  it("reports an upstream error and an answer without KRW", async () => {
    stubFetch({ message: "not found" }, 404);
    await expect(fetchJpyKrwRate("1990-01-01")).rejects.toThrow("환율 조회 실패 (404): not found");
    stubFetch({ date: "2024-05-03", rates: {} });
    await expect(fetchJpyKrwRate()).rejects.toThrow("원화 환율이 없습니다");
  });
});

describe("referenceRateDate", () => {
  const now = new Date("2026-05-10T03:00:00Z");
  it("uses the last day of a finished trip and the latest rate otherwise", () => {
    expect(referenceRateDate("2026-05-05", now)).toBe("2026-05-05");
    expect(referenceRateDate("2026-05-12", now)).toBeUndefined();
    expect(referenceRateDate(undefined, now)).toBeUndefined();
  });
});
