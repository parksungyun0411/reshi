"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useRouterWhileHere } from "@/app/use-router-while-here";
import { db, SAVE_FAILED, type ReceiptRecord } from "@/lib/db/db";
import {
  AMOUNT_FIELDS,
  draftItemsTotal,
  saveDraft,
  toDraft,
  type AmountField,
  type ItemDraft,
  type ReceiptDraft,
} from "@/lib/edit/receipt-edit";
import { formatYen, PAYMENT_LABEL } from "@/lib/format";
import { EMPTY_TOTAL_HELP } from "@/lib/parser/total-check";
import type { PaymentMethod } from "@/lib/parser/types";

const AMOUNT_LABEL: Record<AmountField, string> = {
  subtotal: "소계",
  discount: "전체 할인",
  tax: "소비세",
  total: "합계",
  paid: "받은 금액",
  change: "거스름돈",
};

/** Defined once: an inline ref callback would run, and steal the focus, on every render. */
export const focusOnMount = (element: HTMLElement | null) => element?.focus();

const INPUT = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base";

interface EditFormProps {
  receipt: ReceiptRecord;
  memberIds: string[];
  /** Given when `receipt` is a blank one that is not stored yet: only saving stores it. */
  onDiscard?: () => void;
}

export function EditForm({ receipt, memberIds, onDiscard }: EditFormProps) {
  const router = useRouterWhileHere();
  const [draft, setDraft] = useState(() => toDraft(receipt));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  function change(next: Partial<ReceiptDraft>) {
    setDraft((current) => ({ ...current, ...next }));
  }

  function changeItem(index: number, next: Partial<ItemDraft>) {
    change({ items: draft.items.map((item, i) => (i === index ? { ...item, ...next } : item)) });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const result = await db.transaction("rw", db.receipts, async () => {
        const stored = onDiscard ? receipt : await db.receipts.get(receipt.id);
        const result = saveDraft(receipt, stored, draft, memberIds);
        if (stored && result.ok) await db.receipts.put({ ...stored, ...result.changes, editedAt: Date.now() });
        return result;
      });
      if (result.ok) {
        router.replace(`/receipts/${receipt.id}`);
        return;
      }
      setError(result.error);
    } catch {
      setError(SAVE_FAILED);
    }
    setSaving(false);
  }

  const storeOriginal = receipt.parsed.store.name;

  return (
    <form onSubmit={save} autoComplete="off" className="space-y-4">
      <div>
        {onDiscard ? (
          <button type="button" onClick={onDiscard} className="text-sm text-teal-700">
            ← 저장하지 않고 돌아가기
          </button>
        ) : (
          <Link href={`/receipts/${receipt.id}`} className="text-sm text-teal-700">
            ← 저장하지 않고 돌아가기
          </Link>
        )}
        <h1 ref={onDiscard && focusOnMount} tabIndex={-1} className="mt-2 text-xl font-bold">
          {onDiscard ? "영수증 직접 입력" : "영수증 내용 수정"}
        </h1>
      </div>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm">
        <label className="block">
          <span className="mb-1 block text-slate-600">가게 이름</span>
          <input value={draft.storeName} onChange={(e) => change({ storeName: e.target.value })} className={INPUT} />
          {storeOriginal && <span className="mt-1 block text-xs text-slate-500">원문: {storeOriginal}</span>}
        </label>
        {/* one above the other where a full date does not fit in half the width */}
        <div className="flex flex-wrap gap-2">
          <label className="block min-w-36 flex-1">
            <span className="mb-1 block text-slate-600">날짜</span>
            <input
              type="date"
              value={draft.date}
              onChange={(e) => change({ date: e.target.value })}
              className={INPUT}
            />
          </label>
          <label className="block min-w-36 flex-1">
            <span className="mb-1 block text-slate-600">시간</span>
            <input
              type="time"
              value={draft.time}
              onChange={(e) => change({ time: e.target.value })}
              className={INPUT}
            />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-slate-600">주소</span>
          <input value={draft.address} onChange={(e) => change({ address: e.target.value })} className={INPUT} />
        </label>
        <label className="block">
          <span className="mb-1 block text-slate-600">전화번호</span>
          <input
            type="tel"
            value={draft.phone}
            onChange={(e) => change({ phone: e.target.value })}
            className={INPUT}
          />
        </label>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
        <h2 className="text-base font-semibold">품목</h2>
        <ul className="mt-2 divide-y divide-slate-100">
          {draft.items.map((item, index) => {
            const original = item.source === undefined ? undefined : receipt.parsed.items[item.source].name;
            const position = `${index + 1}번째 품목`;
            return (
              <li key={index} className="space-y-2 py-3">
                <input
                  value={item.name}
                  onChange={(e) => changeItem(index, { name: e.target.value })}
                  placeholder="품목 이름"
                  aria-label={`${position} 이름`}
                  className={INPUT}
                />
                {original && original !== item.name && <p className="text-xs text-slate-500">원문: {original}</p>}
                <div className="flex items-center gap-2">
                  <input
                    value={item.quantity}
                    onChange={(e) => changeItem(index, { quantity: e.target.value })}
                    disabled={item.isDiscount}
                    inputMode="numeric"
                    placeholder="수량"
                    aria-label={`${position} 수량`}
                    className={`${INPUT} max-w-16 disabled:bg-slate-100`}
                  />
                  <input
                    value={item.price}
                    onChange={(e) => changeItem(index, { price: e.target.value })}
                    inputMode="numeric"
                    placeholder="금액(엔)"
                    aria-label={`${position} 금액`}
                    className={`${INPUT} min-w-0 flex-1 text-right tabular-nums`}
                  />
                  <label className="flex shrink-0 items-center gap-1 text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.isDiscount}
                      onChange={(e) => changeItem(index, { isDiscount: e.target.checked })}
                      className="h-5 w-5 accent-teal-700"
                    />
                    할인
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      // the next item takes over this row, except when the last row goes away
                      if (index === draft.items.length - 1) addButton.current?.focus();
                      change({ items: draft.items.filter((_, i) => i !== index) });
                    }}
                    aria-label={`${position} 삭제`}
                    className="shrink-0 px-2 py-2 text-red-600"
                  >
                    삭제
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          ref={addButton}
          onClick={() =>
            change({ items: [...draft.items, { name: "", price: "", quantity: "", isDiscount: false }] })
          }
          className="mt-2 w-full rounded-lg border border-teal-700 py-2 font-medium text-teal-700"
        >
          품목 추가
        </button>
        <p className="mt-3 flex justify-between font-medium">
          <span>품목 합계</span>
          <span className="tabular-nums">{formatYen(draftItemsTotal(draft.items))}</span>
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm">
        <h2 className="text-base font-semibold">합계</h2>
        <div className="grid grid-cols-2 gap-2">
          {AMOUNT_FIELDS.map((field) => (
            <label key={field} className="block">
              <span className="mb-1 block text-slate-600">{AMOUNT_LABEL[field]}(엔)</span>
              <input
                value={draft.amounts[field]}
                onChange={(e) => change({ amounts: { ...draft.amounts, [field]: e.target.value } })}
                inputMode="numeric"
                className={`${INPUT} text-right tabular-nums`}
              />
            </label>
          ))}
        </div>
        <label className="block">
          <span className="mb-1 block text-slate-600">결제 수단</span>
          <select
            value={draft.paymentMethod}
            onChange={(e) => change({ paymentMethod: e.target.value as PaymentMethod | "" })}
            className={INPUT}
          >
            <option value="">선택 안 함</option>
            {Object.entries(PAYMENT_LABEL).map(([method, label]) => (
              <option key={method} value={method}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-slate-500">
          나눠 내기와 여행 총 지출은 합계를 기준으로 계산합니다. {EMPTY_TOTAL_HELP}
        </p>
      </section>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" className="w-full rounded-xl bg-teal-700 py-3 font-semibold text-white">
        저장
      </button>
    </form>
  );
}
