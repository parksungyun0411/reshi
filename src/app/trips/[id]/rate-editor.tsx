"use client";

import { useRef, useState, type FormEvent } from "react";
import { db, SAVE_FAILED, type Trip } from "@/lib/db/db";
import { referenceRateDate, type FxRate } from "@/lib/fx/frankfurter";

/** The trip's yen-won rate: typed by hand (e.g. the rate the money was exchanged at) or the ECB reference rate. */
export function RateEditor({ trip }: { trip: Trip }) {
  const stored = String(trip.krwPer100Jpy ?? "");
  const [text, setText] = useState(stored);
  const [shown, setShown] = useState(stored);
  /** Whether the user typed a rate after asking for the reference rate. */
  const typed = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Follow a rate that was changed in another tab, unless something else is typed here.
  if (stored !== shown) {
    setShown(stored);
    if (text === shown) setText(stored);
  }

  async function save(krwPer100Jpy: number | undefined) {
    setError("");
    setText(String(krwPer100Jpy ?? ""));
    await db.trips.update(trip.id, { krwPer100Jpy, krwRateDate: undefined }).catch(() => setError(SAVE_FAILED));
  }

  /** False when the rate was changed, here or in another tab, while the reference rate was on its way. */
  async function saveReferenceRate(krwPer100Jpy: number, krwRateDate?: string): Promise<boolean> {
    if (typed.current) return false;
    let saved = false;
    await db.trips
      .update(trip.id, (now) => {
        if (now.krwPer100Jpy !== trip.krwPer100Jpy || now.krwRateDate !== trip.krwRateDate) return false;
        now.krwPer100Jpy = krwPer100Jpy;
        now.krwRateDate = krwRateDate;
        saved = true;
      })
      .catch(() => {
        throw new Error(SAVE_FAILED);
      });
    if (saved && !typed.current) setText(String(krwPer100Jpy));
    return saved;
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const typed = text.replace(/,/g, "").trim();
    if (!typed) {
      void save(undefined);
      return;
    }
    const rate = Number(typed);
    if (!Number.isFinite(rate) || rate <= 0) {
      setError("환율은 0보다 큰 숫자로 입력해 주세요.");
      return;
    }
    void save(rate);
  }

  async function loadReferenceRate() {
    if (loading) return;
    setLoading(true);
    typed.current = false;
    setError("");
    try {
      const date = referenceRateDate(trip.endDate, new Date());
      const response = await fetch(`/api/fx${date ? `?date=${date}` : ""}`).catch(() => {
        throw new Error("서버에 연결할 수 없습니다. 환율을 직접 입력해 주세요.");
      });
      const json = (await response.json().catch(() => null)) as (Partial<FxRate> & { error?: string }) | null;
      if (!response.ok || json?.krwPer100Jpy === undefined) {
        throw new Error(json?.error ?? `환율을 불러오지 못했습니다. (${response.status})`);
      }
      if (!(await saveReferenceRate(json.krwPer100Jpy, json.date))) {
        throw new Error(`불러오는 사이 환율이 바뀌어 기준 환율(${json.krwPer100Jpy}원)은 넣지 않았습니다.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "환율을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
      <h2 className="text-base font-semibold">환율</h2>
      <form onSubmit={onSubmit} className="mt-2 flex items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-slate-600">100엔 =</span>
          <input
            value={text}
            onChange={(e) => {
              typed.current = true;
              setText(e.target.value);
            }}
            inputMode="decimal"
            placeholder="예: 900"
            className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-right text-base tabular-nums"
          />
          <span className="shrink-0 text-slate-600">원</span>
        </label>
        <button type="submit" className="shrink-0 rounded-lg border border-teal-700 px-4 py-2 font-medium text-teal-700">
          적용
        </button>
      </form>
      <button
        type="button"
        onClick={() => void loadReferenceRate()}
        aria-disabled={loading} // `disabled` would drop the focus
        className="mt-2 text-teal-700 underline aria-disabled:opacity-50"
      >
        {loading ? "불러오는 중..." : "기준 환율 불러오기"}
      </button>
      {trip.krwRateDate && (
        <p className="mt-1 text-xs text-slate-500">
          유럽중앙은행 기준 환율({trip.krwRateDate})입니다. 실제 환전·카드 결제 금액과는 다릅니다.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
