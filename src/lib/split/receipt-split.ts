import type { ReceiptRecord } from "../db/db";
import type { ParsedItem, ParsedReceipt, ParsedTotals } from "../parser/types";
import { splitByItems, splitEqual, type Shares } from "./split";

/** Item sum with the receipt-level discount and, when the prices exclude it (外税), the tax. */
export function totalFromItems(items: ParsedItem[], { discount = 0, tax = 0, taxIncluded }: ParsedTotals): number {
  return items.reduce((sum, item) => sum + item.price, 0) + discount + (taxIncluded === false ? tax : 0);
}

/** What was actually charged: the printed total, or one worked out from the items when none was read. */
export function receiptTotal({ items, totals }: ParsedReceipt): number {
  return totals.total ?? totalFromItems(items, totals);
}

/** How many receipts go into a sum with an amount worked out from the items, because their 合計 was not read. */
export function countUnreadTotals(receipts: Pick<ReceiptRecord, "parsed">[]): number {
  return receipts.filter(({ parsed }) => parsed.totals.total === undefined).length;
}

/**
 * Per-member shares for one receipt. In "items" mode a discount line follows
 * whoever shares the product right above it, and the gap between the item
 * prices and the total (外税 tax, receipt-level discount) is prorated.
 */
export function computeShares(
  parsed: ParsedReceipt,
  mode: "equal" | "items",
  assignments: Record<number, string[]>,
  memberIds: string[],
): Shares {
  const total = receiptTotal(parsed);
  if (mode === "equal") return splitEqual(total, memberIds);

  const effective: Record<number, string[]> = {};
  let productIndex = -1;
  parsed.items.forEach((item, index) => {
    if (!item.isDiscount) productIndex = index;
    const source = assignments[index] ?? (item.isDiscount ? assignments[productIndex] : undefined);
    if (source) effective[index] = source;
  });

  const itemsTotal = parsed.items.reduce((sum, item) => sum + item.price, 0);
  return splitByItems(parsed.items, effective, total - itemsTotal, memberIds);
}

/** Shares as last split, equal when nobody split it yet. Worked out again so they always add up to `receiptTotal`. */
export function receiptShares({ parsed, split }: Pick<ReceiptRecord, "parsed" | "split">, memberIds: string[]): Shares {
  return computeShares(parsed, split?.mode ?? "equal", split?.assignments ?? {}, memberIds);
}
