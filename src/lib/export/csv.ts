import type { ReceiptRecord, Trip } from "../db/db";
import { itemLabel } from "../edit/receipt-edit";
import { formatPurchasedAt, PAYMENT_LABEL } from "../format";
import { receiptShares, receiptTotal } from "../split/receipt-split";
import { CATEGORY_LABEL, categoryOf } from "../stats/category";

type Cell = string | number | undefined;

function escapeCell(value: Cell): string {
  if (value === undefined) return "";
  if (typeof value === "number") return String(value);
  // OCR text can start with a character that spreadsheets run as a formula.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV. The BOM makes Excel read the Korean and Japanese text as UTF-8. */
export function toCsv(rows: Cell[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(escapeCell).join(",") + "\r\n").join("");
}

function storeLabel(receipt: ReceiptRecord): string {
  const name = receipt.parsed.store.name;
  return receipt.translated[name] ?? name;
}

function byPurchaseDate(receipts: ReceiptRecord[]): ReceiptRecord[] {
  return [...receipts].sort(
    (a, b) =>
      (a.parsed.purchasedAt ?? "9999").localeCompare(b.parsed.purchasedAt ?? "9999") || a.createdAt - b.createdAt,
  );
}

/** One row per receipt with who paid and what each member owes. */
export function receiptsCsv(trip: Trip, receipts: ReceiptRecord[]): string {
  const memberIds = trip.members.map((m) => m.id);
  const rate = trip.krwPer100Jpy;
  const header = ["구매 일시", "가게", "가게(원문)", "카테고리", "합계(엔)", "합계(원)", "결제 수단", "결제한 사람"];
  return toCsv([
    [...header, ...trip.members.map((m) => `${m.name} 부담(엔)`), "비고"],
    ...byPurchaseDate(receipts).map((receipt) => {
      const { parsed, split } = receipt;
      const total = receiptTotal(parsed);
      const shares = receiptShares(receipt, memberIds);
      return [
        formatPurchasedAt(parsed.purchasedAt),
        storeLabel(receipt),
        parsed.store.name,
        CATEGORY_LABEL[categoryOf(receipt)],
        total,
        rate === undefined ? undefined : Math.round((total * rate) / 100),
        parsed.totals.paymentMethod && PAYMENT_LABEL[parsed.totals.paymentMethod],
        trip.members.find((m) => m.id === split?.paidBy)?.name,
        ...memberIds.map((id) => shares[id] ?? 0),
        parsed.totals.total === undefined ? "합계 미확인(품목으로 계산)" : undefined,
      ];
    }),
  ]);
}

/** One row per item line, discounts as negative amounts. */
export function itemsCsv(receipts: ReceiptRecord[]): string {
  return toCsv([
    ["구매 일시", "가게", "품목", "품목(원문)", "수량", "금액(엔)", "세율(%)"],
    ...byPurchaseDate(receipts).flatMap((receipt) =>
      receipt.parsed.items.map((item) => [
        formatPurchasedAt(receipt.parsed.purchasedAt),
        storeLabel(receipt),
        itemLabel(item, receipt.translated),
        item.name,
        item.quantity,
        item.price,
        item.taxRate,
      ]),
    ),
  ]);
}
