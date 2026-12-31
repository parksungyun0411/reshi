"use client";

import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Missing } from "@/app/missing";
import { db, type ReceiptRecord, type Trip } from "@/lib/db/db";
import { itemsCsv, receiptsCsv } from "@/lib/export/csv";
import { formatKrw, formatPurchasedAt, formatYen } from "@/lib/format";
import { countUnreadTotals, receiptShares, receiptTotal } from "@/lib/split/receipt-split";
import { settle } from "@/lib/split/split";
import { RateEditor } from "./rate-editor";

interface MemberSummary {
  id: string;
  name: string;
  /** What this member owes across all receipts. */
  share: number;
  /** What this member paid at the register. */
  paid: number;
}

function summarize(trip: Trip, receipts: ReceiptRecord[]) {
  const memberIds = trip.members.map((m) => m.id);
  const summaries: MemberSummary[] = trip.members.map((m) => ({ ...m, share: 0, paid: 0 }));
  const balances: Record<string, number> = Object.fromEntries(memberIds.map((id) => [id, 0]));
  let unpaidCount = 0;

  for (const receipt of receipts) {
    const shares = receiptShares(receipt, memberIds);
    const payer = summaries.find((s) => s.id === receipt.split?.paidBy);
    for (const summary of summaries) {
      const share = shares[summary.id] ?? 0;
      summary.share += share;
      if (payer) balances[summary.id] -= share;
    }
    if (payer) {
      const total = receiptTotal(receipt.parsed);
      payer.paid += total;
      balances[payer.id] += total;
    } else {
      unpaidCount += 1;
    }
  }
  return { summaries, transfers: settle(balances), unpaidCount };
}

function download(fileName: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const trip = useLiveQuery(async () => (await db.trips.get(id)) ?? null, [id]);
  const receipts = useLiveQuery(() => db.receipts.where("tripId").equals(id).reverse().sortBy("createdAt"), [id]);

  if (trip === undefined || receipts === undefined) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  if (trip === null) {
    return <Missing>여행을 찾을 수 없습니다.</Missing>;
  }

  const tripTotal = receipts.reduce((sum, receipt) => sum + receiptTotal(receipt.parsed), 0);
  const unreadCount = countUnreadTotals(receipts);
  const { summaries, transfers, unpaidCount } = summarize(trip, receipts);
  const nameOf = (memberId: string) => trip.members.find((m) => m.id === memberId)?.name ?? "?";

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-xl font-bold">{trip.name}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {[trip.startDate, trip.endDate].filter(Boolean).join(" ~ ") || "날짜 미정"} ·{" "}
          {trip.members.map((m) => m.name).join(", ")}
        </p>
      </section>

      <section className="rounded-2xl bg-teal-700 p-4 text-white">
        <p className="text-sm text-teal-100">여행 총 지출</p>
        <p className="mt-1 text-3xl font-bold tabular-nums">{formatYen(tripTotal)}</p>
        <p className="mt-1 text-sm text-teal-100">
          {trip.krwPer100Jpy !== undefined && `${formatKrw(tripTotal, trip.krwPer100Jpy)} · `}영수증 {receipts.length}장
        </p>
        {unreadCount > 0 && (
          <p className="mt-1 text-sm text-teal-100">합계 미확인 {unreadCount}장 포함 (품목으로 계산한 금액)</p>
        )}
      </section>

      <Link
        href={`/trips/${trip.id}/scan`}
        className="block rounded-xl bg-slate-900 py-3 text-center font-semibold text-white"
      >
        영수증 스캔하기
      </Link>

      <section>
        <h2 className="mb-2 font-semibold">멤버별 정산</h2>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">멤버</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-medium">부담액</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-medium">결제액</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((summary) => (
                <tr key={summary.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{summary.name}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatYen(summary.share)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatYen(summary.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {transfers.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-2xl border border-slate-200 bg-white p-3 text-sm">
            {transfers.map((transfer) => (
              <li key={`${transfer.from}-${transfer.to}`} className="flex justify-between">
                <span>
                  {nameOf(transfer.from)} → {nameOf(transfer.to)}
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className="font-semibold">{formatYen(transfer.amount)}</span>
                  {trip.krwPer100Jpy !== undefined && (
                    <span className="block text-xs text-slate-500">{formatKrw(transfer.amount, trip.krwPer100Jpy)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {unreadCount > 0 && (
          <p className="mt-2 text-xs text-slate-500">
            합계를 읽지 못한 영수증 {unreadCount}장은 품목으로 계산한 금액으로 정산했습니다. 영수증 수정 화면에서 합계를
            입력해 주세요.
          </p>
        )}
        {unpaidCount > 0 && (
          <p className="mt-2 text-xs text-slate-500">
            결제자가 지정되지 않은 영수증 {unpaidCount}장은 송금 계산에서 빠져 있습니다. 영수증 화면에서 결제자를
            선택해 주세요.
          </p>
        )}
      </section>

      <RateEditor key={trip.id} trip={trip} />

      <section>
        <h2 className="mb-2 font-semibold">영수증</h2>
        {receipts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            아직 영수증이 없습니다.
          </p>
        ) : (
          <ul className="space-y-2">
            {receipts.map((receipt) => {
              const storeName = receipt.parsed.store.name;
              return (
                <li key={receipt.id}>
                  <Link
                    href={`/receipts/${receipt.id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {receipt.translated[storeName] ?? (storeName || "가게 미확인")}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">{formatPurchasedAt(receipt.parsed.purchasedAt)}</p>
                    </div>
                    <p className="shrink-0 text-right font-semibold tabular-nums">
                      {formatYen(receiptTotal(receipt.parsed))}
                      {receipt.parsed.totals.total === undefined && (
                        <span className="block text-xs font-normal text-slate-500">합계 미확인</span>
                      )}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {receipts.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">통계와 내보내기</h2>
          <div className="grid grid-cols-3 gap-2 text-center text-sm font-medium text-slate-700">
            <Link
              href={`/trips/${trip.id}/stats`}
              className="rounded-xl border border-slate-300 bg-white py-3 active:bg-slate-50"
            >
              지출 통계
            </Link>
            <button
              type="button"
              onClick={() => download(`${trip.name}-영수증.csv`, receiptsCsv(trip, receipts))}
              className="rounded-xl border border-slate-300 bg-white py-3 active:bg-slate-50"
            >
              영수증 CSV
            </button>
            <button
              type="button"
              onClick={() => download(`${trip.name}-품목.csv`, itemsCsv(receipts))}
              className="rounded-xl border border-slate-300 bg-white py-3 active:bg-slate-50"
            >
              품목 CSV
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
