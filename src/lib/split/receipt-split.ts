import type { ReceiptRecord } from "../db/db";
import type { ParsedReceipt } from "../parser/types";
import { splitByItems, splitEqual, type Shares } from "./split";

/** What was actually charged: the printed total, or the item sum when no total was read. */
export function receiptTotal(parsed: ParsedReceipt): number {
  return parsed.totals.total ?? parsed.items.reduce((sum, item) => sum + item.price, 0);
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

/** Saved shares, or an equal split for a receipt nobody has split yet. */
export function receiptShares({ parsed, split }: Pick<ReceiptRecord, "parsed" | "split">, memberIds: string[]): Shares {
  return split?.shares ?? computeShares(parsed, "equal", {}, memberIds);
}
