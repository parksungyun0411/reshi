"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Missing } from "@/app/missing";
import { useRouterWhileHere } from "@/app/use-router-while-here";
import { db, SAVE_FAILED, type Member, type ReceiptRecord, type ReceiptSplit } from "@/lib/db/db";
import { useRecords } from "@/lib/db/use-records";
import { itemLabel } from "@/lib/edit/receipt-edit";
import { formatKrw, formatPurchasedAt, formatYen, PAYMENT_LABEL } from "@/lib/format";
import type { ParsedReceipt } from "@/lib/parser/types";
import { changeSplit, computeShares, receiptTotal, toggleMember } from "@/lib/split/receipt-split";
import { CATEGORIES, CATEGORY_LABEL, categoryOf, type Category } from "@/lib/stats/category";

function ConfidenceBadge({ confidence, edited }: { confidence: number; edited: boolean }) {
  if (edited) {
    return (
      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
        직접 수정함
      </span>
    );
  }
  const percent = Math.round(confidence * 100);
  const [label, color] =
    confidence >= 0.8
      ? ["인식 양호", "bg-emerald-100 text-emerald-800"]
      : confidence >= 0.5
        ? ["확인 필요", "bg-amber-100 text-amber-800"]
        : ["인식 불안정", "bg-red-100 text-red-800"];
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>
      {label} {percent}%
    </span>
  );
}

function TotalsBlock({ parsed, krwPer100Jpy }: { parsed: ParsedReceipt; krwPer100Jpy?: number }) {
  const { totals } = parsed;
  const rows: [string, number | undefined][] = [
    ["소계", totals.subtotal],
    ["할인", totals.discount],
    [`소비세 8%${totals.taxIncluded ? " (포함)" : ""}`, totals.taxByRate?.[8]],
    [`소비세 10%${totals.taxIncluded ? " (포함)" : ""}`, totals.taxByRate?.[10]],
    [`소비세${totals.taxIncluded ? " (포함)" : ""}`, totals.taxByRate ? undefined : totals.tax],
  ];
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
      <dl className="space-y-1.5">
        {rows.map(
          ([label, value]) =>
            value !== undefined && (
              <div key={label} className="flex justify-between text-slate-600">
                <dt>{label}</dt>
                <dd className="tabular-nums">{formatYen(value)}</dd>
              </div>
            ),
        )}
        <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold">
          <dt>합계</dt>
          <dd className="tabular-nums">{totals.total !== undefined ? formatYen(totals.total) : "미확인"}</dd>
        </div>
        {totals.total === undefined && (
          <div className="flex flex-wrap justify-between text-slate-600">
            <dt>품목으로 계산한 금액</dt>
            <dd className="tabular-nums">{formatYen(receiptTotal(parsed))}</dd>
            <dd className="mt-1 w-full text-xs text-slate-500">
              합계를 읽지 못해 여행 총액과 나눠 내기에 이 금액을 씁니다. 내용 수정에서 합계를 입력해 주세요.
            </dd>
          </div>
        )}
        {totals.total !== undefined && krwPer100Jpy !== undefined && (
          <div className="flex justify-between text-slate-600">
            <dt>원화 환산</dt>
            <dd className="tabular-nums">{formatKrw(totals.total, krwPer100Jpy)}</dd>
          </div>
        )}
        {totals.paid !== undefined && (
          <div className="flex justify-between text-slate-600">
            <dt>받은 금액</dt>
            <dd className="tabular-nums">{formatYen(totals.paid)}</dd>
          </div>
        )}
        {totals.change !== undefined && (
          <div className="flex justify-between text-slate-600">
            <dt>거스름돈</dt>
            <dd className="tabular-nums">{formatYen(totals.change)}</dd>
          </div>
        )}
        {totals.paymentMethod && (
          <div className="flex justify-between text-slate-600">
            <dt>결제 수단</dt>
            <dd>{PAYMENT_LABEL[totals.paymentMethod]}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

interface SplitEditorProps {
  receipt: ReceiptRecord;
  members: Member[];
  /** Given a function of the stored receipt: a quick second tap comes before the first one is drawn. */
  onSave: (change: (stored: ReceiptRecord) => { split: ReceiptSplit }) => void;
}

function SplitEditor({ receipt, members, onSave }: SplitEditorProps) {
  const memberIds = members.map((m) => m.id);
  const mode = receipt.split?.mode ?? "equal";
  const assignments = receipt.split?.assignments ?? {};
  const paidBy = receipt.split?.paidBy;
  const shares = computeShares(receipt.parsed, mode, assignments, memberIds);

  function save(change: Partial<ReceiptSplit>) {
    onSave((stored) => ({ split: changeSplit(stored, change, memberIds) }));
  }

  function toggle(itemIndex: number, memberId: string) {
    onSave((stored) => {
      const next = toggleMember(stored.split?.assignments ?? {}, itemIndex, memberId, memberIds);
      return { split: changeSplit(stored, { assignments: next }, memberIds) };
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">나눠 내기</h2>

      <label className="block text-sm">
        <span className="mb-1 block text-slate-600">결제한 사람</span>
        <select
          value={paidBy ?? ""}
          onChange={(e) => save({ paidBy: e.target.value || undefined })}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
        >
          <option value="">선택 안 함</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center justify-between text-sm">
        <span>똑같이 나누기</span>
        <input
          type="checkbox"
          checked={mode === "equal"}
          onChange={(e) => save({ mode: e.target.checked ? "equal" : "items" })}
          className="h-5 w-5 accent-teal-700"
        />
      </label>

      {mode === "items" && (
        <ul className="space-y-3 border-t border-slate-100 pt-3">
          {receipt.parsed.items.map((item, index) =>
            item.isDiscount ? null : (
              <li key={index} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{itemLabel(item, receipt.translated)}</span>
                  <span className="shrink-0 tabular-nums text-slate-600">{formatYen(item.price)}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {members.map((member) => {
                    const active = (assignments[index] ?? memberIds).includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggle(index, member.id)}
                        className={`rounded-full px-3 py-1 text-xs ${
                          active ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {member.name}
                      </button>
                    );
                  })}
                </div>
              </li>
            ),
          )}
          <li className="text-xs text-slate-500">
            할인은 바로 위 품목을 고른 사람에게, 별도 세금은 각자 고른 품목 금액에 비례해 나눕니다.
          </li>
        </ul>
      )}

      <ul className="space-y-1 border-t border-slate-100 pt-3 text-sm">
        {members.map((member) => (
          <li key={member.id} className="flex justify-between">
            <span>
              {member.name}
              {member.id === paidBy && <span className="ml-1 text-xs text-teal-700">결제</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatYen(shares[member.id] ?? 0)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouterWhileHere();
  const [showOriginal, setShowOriginal] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);

  const data = useRecords(async () => {
    const receipt = await db.receipts.get(id);
    if (!receipt) return null;
    return { receipt, trip: (await db.trips.get(receipt.tripId)) ?? null };
  }, [id]);

  if (data === undefined || (data === null && removing)) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  if (data === null) {
    return <Missing>영수증을 찾을 수 없습니다.</Missing>;
  }

  const { receipt, trip } = data;
  const { parsed, translated } = receipt;
  const { store, totals } = parsed;
  const label = (text: string) => (showOriginal ? text : (translated[text] ?? text));
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.address ?? store.name)}`;

  async function save(change: (stored: ReceiptRecord) => Partial<Pick<ReceiptRecord, "category" | "split">>) {
    setError("");
    await db.receipts
      .update(receipt.id, (stored) => {
        Object.assign(stored, change(stored));
      })
      .catch(() => setError(SAVE_FAILED));
  }

  async function remove() {
    if (!window.confirm("이 영수증을 삭제할까요?")) return;
    setError("");
    setRemoving(true);
    try {
      await db.receipts.delete(receipt.id);
      router.replace(`/trips/${receipt.tripId}`);
    } catch {
      setRemoving(false);
      setError("삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
  }

  return (
    <div className="space-y-4">
      <Link href={`/trips/${receipt.tripId}`} className="text-sm text-teal-700">
        ← {trip?.name ?? "여행"}
      </Link>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold">{label(store.name) || "가게 미확인"}</h1>
            {!showOriginal && store.name && translated[store.name] && (
              <p className="text-sm text-slate-500">{store.name}</p>
            )}
          </div>
          <ConfidenceBadge confidence={parsed.confidence} edited={receipt.editedAt !== undefined} />
        </div>
        <dl className="mt-3 space-y-1 text-sm text-slate-600">
          <div>
            <dt className="sr-only">구매 일시</dt>
            <dd>{formatPurchasedAt(parsed.purchasedAt)}</dd>
          </div>
          {store.address && (
            <div>
              <dt className="sr-only">주소</dt>
              <dd>{store.address}</dd>
            </div>
          )}
          {store.phone && (
            <div>
              <dt className="sr-only">전화번호</dt>
              <dd>
                <a href={`tel:${store.phone}`} className="underline">
                  {store.phone}
                </a>
              </dd>
            </div>
          )}
        </dl>
        {(store.address || store.name) && (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 block rounded-lg border border-teal-700 py-2 text-center text-sm font-medium text-teal-700"
          >
            Google 지도에서 보기
          </a>
        )}
        <div className="mt-3 flex items-center gap-2">
          <select
            aria-label="카테고리"
            value={categoryOf(receipt)}
            onChange={(e) => {
              const category = e.target.value as Category;
              void save(() => ({ category }));
            }}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABEL[category]}
              </option>
            ))}
          </select>
          <Link
            href={`/receipts/${receipt.id}/edit`}
            className="shrink-0 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
          >
            내용 수정
          </Link>
        </div>
      </section>

      {parsed.warnings.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">확인이 필요한 부분</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {parsed.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="font-semibold">품목 {parsed.items.filter((item) => !item.isDiscount).length}개</h2>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs" role="group" aria-label="품목 이름 언어">
            {(
              [
                ["번역", false],
                ["원문", true],
              ] as const
            ).map(([text, original]) => (
              <button
                key={text}
                type="button"
                aria-pressed={showOriginal === original}
                onClick={() => setShowOriginal(original)}
                className={`rounded-md px-3 py-1 ${showOriginal === original ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
        {parsed.items.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">읽어 낸 품목이 없습니다.</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">품목</span>
                </th>
                <th scope="col">
                  <span className="sr-only">금액</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {parsed.items.map((item, index) => (
                <tr key={index} className="border-t border-slate-100 align-top">
                  <td className={`px-4 py-2.5 ${item.isDiscount ? "pl-8 text-red-600" : ""}`}>
                    <span>{showOriginal ? item.name : itemLabel(item, translated)}</span>
                    <span className="ml-1.5 space-x-1 whitespace-nowrap text-xs text-slate-500">
                      {item.quantity !== undefined && (
                        <span>
                          {item.unitPrice !== undefined && `${formatYen(item.unitPrice)} `}×{item.quantity}
                        </span>
                      )}
                      {item.taxRate === 8 && <span className="rounded bg-emerald-50 px-1 text-emerald-700">8%</span>}
                    </span>
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-2.5 text-right tabular-nums ${item.isDiscount ? "text-red-600" : ""}`}
                  >
                    {formatYen(item.price)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <TotalsBlock parsed={parsed} krwPer100Jpy={trip?.krwPer100Jpy} />

      {trip && trip.members.length > 0 ? (
        <SplitEditor receipt={receipt} members={trip.members} onSave={(change) => void save(change)} />
      ) : (
        <p className="text-sm text-slate-500">이 영수증이 속한 여행을 찾을 수 없어 나눠 내기를 할 수 없습니다.</p>
      )}

      {receipt.imageDataUrl && (
        <details className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-medium">영수증 사진 / 인식 원문</summary>
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL, nothing for next/image to optimize */}
          <img src={receipt.imageDataUrl} alt="영수증 사진" className="mt-3 w-full rounded-lg" />
          <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            {parsed.rawLines.join("\n")}
          </pre>
        </details>
      )}

      <p className="text-center text-sm text-slate-500">
        {totals.total === undefined ? "품목으로 계산한 금액" : "합계"} {formatYen(receiptTotal(parsed))} ·{" "}
        <button type="button" onClick={remove} className="text-red-600 underline">
          영수증 삭제
        </button>
      </p>

      {error && (
        <p
          role="alert"
          className="sticky bottom-4 z-10 rounded-xl bg-red-700 p-4 text-sm text-white shadow-lg"
        >
          {error}
        </p>
      )}
    </div>
  );
}
