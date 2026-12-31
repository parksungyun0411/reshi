"use client";

import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Missing } from "@/app/missing";
import { db } from "@/lib/db/db";
import { formatKrw, formatPurchasedAt, formatYen } from "@/lib/format";
import { countUnreadTotals } from "@/lib/split/receipt-split";
import { CATEGORY_LABEL } from "@/lib/stats/category";
import { totalsByCategory, totalsByDate, type StatRow } from "@/lib/stats/stats";

interface BarListProps<K extends string> {
  title: string;
  rows: StatRow<K>[];
  labelOf: (key: K) => string;
  krwPer100Jpy?: number;
}

function BarList<K extends string>({ title, rows, labelOf, krwPer100Jpy }: BarListProps<K>) {
  const max = Math.max(...rows.map((row) => row.total), 1);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-3 space-y-3 text-sm">
        {rows.map((row) => (
          <li key={row.key}>
            <div className="flex justify-between gap-3">
              <span>
                {labelOf(row.key)} <span className="text-xs text-slate-500">{row.count}장</span>
              </span>
              <span className="font-semibold tabular-nums">{formatYen(row.total)}</span>
            </div>
            <div className="mt-1 h-2 bg-slate-100" aria-hidden>
              <div
                className="h-full rounded-r bg-teal-700"
                style={{ width: `${(Math.max(row.total, 0) / max) * 100}%` }}
              />
            </div>
            {krwPer100Jpy !== undefined && (
              <p className="mt-0.5 text-right text-xs tabular-nums text-slate-500">
                {formatKrw(row.total, krwPer100Jpy)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function StatsPage() {
  const { id } = useParams<{ id: string }>();
  const trip = useLiveQuery(async () => (await db.trips.get(id)) ?? null, [id]);
  const receipts = useLiveQuery(() => db.receipts.where("tripId").equals(id).toArray(), [id]);

  if (trip === undefined || receipts === undefined) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  if (trip === null) {
    return <Missing>여행을 찾을 수 없습니다.</Missing>;
  }

  const unreadCount = countUnreadTotals(receipts);

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/trips/${id}`} className="text-sm text-teal-700">
          ← {trip.name}
        </Link>
        <h1 className="mt-2 text-xl font-bold">지출 통계</h1>
      </div>
      {receipts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          아직 영수증이 없습니다.
        </p>
      ) : (
        <>
          <BarList
            title="카테고리별"
            rows={totalsByCategory(receipts)}
            labelOf={(category) => CATEGORY_LABEL[category]}
            krwPer100Jpy={trip.krwPer100Jpy}
          />
          <BarList
            title="날짜별"
            rows={totalsByDate(receipts)}
            labelOf={(date) => formatPurchasedAt(date || undefined)}
            krwPer100Jpy={trip.krwPer100Jpy}
          />
          {unreadCount > 0 && (
            <p className="text-xs text-slate-500">
              합계를 읽지 못한 영수증 {unreadCount}장은 품목으로 계산한 금액으로 더했습니다.
            </p>
          )}
          <p className="text-xs text-slate-500">
            카테고리는 가게 이름으로 추정합니다. 다르면 영수증 화면에서 바꿀 수 있습니다.
          </p>
        </>
      )}
    </div>
  );
}
