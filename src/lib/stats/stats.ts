import type { ReceiptRecord } from "../db/db";
import { receiptTotal } from "../split/receipt-split";
import { categoryOf, type Category } from "./category";

export interface StatRow<K extends string> {
  key: K;
  total: number;
  count: number;
}

type StatReceipt = Pick<ReceiptRecord, "category" | "parsed">;

function groupTotals<K extends string>(receipts: StatReceipt[], keyOf: (receipt: StatReceipt) => K): StatRow<K>[] {
  const rows = new Map<K, StatRow<K>>();
  for (const receipt of receipts) {
    const key = keyOf(receipt);
    const row = rows.get(key) ?? { key, total: 0, count: 0 };
    row.total += receiptTotal(receipt.parsed);
    row.count += 1;
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** Spending per purchase date, oldest first. Receipts without a date are grouped under "" at the end. */
export function totalsByDate(receipts: StatReceipt[]): StatRow<string>[] {
  return groupTotals(receipts, (receipt) => receipt.parsed.purchasedAt?.slice(0, 10) ?? "").sort((a, b) =>
    a.key === "" || b.key === "" ? (a.key === "" ? 1 : -1) : a.key.localeCompare(b.key),
  );
}

/** Spending per category, largest first. */
export function totalsByCategory(receipts: StatReceipt[]): StatRow<Category>[] {
  return groupTotals(receipts, categoryOf).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}
