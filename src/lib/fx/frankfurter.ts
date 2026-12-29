import { fetchJson } from "../fetch-json";

const ENDPOINT = "https://api.frankfurter.dev/v1";

export interface FxRate {
  krwPer100Jpy: number;
  /** Date the rate was published for; the last business day when the requested date has none. */
  date: string;
}

interface FrankfurterResponse {
  date?: string;
  rates?: { KRW?: number };
  message?: string;
}

/** European Central Bank reference rate (no API key). `date` is `YYYY-MM-DD`, or omitted for the latest rate. */
export async function fetchJpyKrwRate(date?: string): Promise<FxRate> {
  const url = `${ENDPOINT}/${date ?? "latest"}?base=JPY&symbols=KRW&amount=100`;
  const { res, body } = await fetchJson<FrankfurterResponse>("환율", url);
  if (!res.ok) {
    throw new Error(`환율 조회 실패 (${res.status}): ${body?.message ?? res.statusText}`);
  }
  if (!body?.date || typeof body.rates?.KRW !== "number") {
    throw new Error("환율 응답에 원화 환율이 없습니다.");
  }
  return { krwPer100Jpy: body.rates.KRW, date: body.date };
}

/** A finished trip uses the rate of its last day, a trip still going on (or without dates) the latest one. */
export function referenceRateDate(tripEndDate: string | undefined, now: Date): string | undefined {
  return tripEndDate && tripEndDate < now.toISOString().slice(0, 10) ? tripEndDate : undefined;
}
