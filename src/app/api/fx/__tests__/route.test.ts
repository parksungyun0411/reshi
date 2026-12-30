import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../route";

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

const RESPONSE = { amount: 100, base: "JPY", date: "2024-05-03", rates: { KRW: 887.04 } };

describe("GET /api/fx", () => {
  it("returns the rate", async () => {
    stubFetch(RESPONSE);
    const response = await GET(new Request("http://localhost/api/fx?date=2024-05-03"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ krwPer100Jpy: 887.04, date: "2024-05-03" });
  });

  it.each(["../latest", "2024-99-99", "2024-02-30", "2023-02-29"])("rejects %s without calling the service", async (date) => {
    const fetchMock = stubFetch(RESPONSE);
    const response = await GET(new Request(`http://localhost/api/fx?date=${date}`));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 502 when the service fails", async () => {
    stubFetch({ message: "boom" }, 500);
    const response = await GET(new Request("http://localhost/api/fx"));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("환율 조회 실패");
  });
});
