import type { ReceiptRecord, ReceiptSplit } from "../db/db";
import { itemSum, totalFromItems } from "../parser/total-check";
import type { ParsedReceipt } from "../parser/types";
import { splitByItems, splitEqual, type Shares } from "./split";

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

  return splitByItems(parsed.items, effective, total - itemSum(parsed.items), memberIds);
}

/** Shares as last split, equal when nobody split it yet. Worked out again so they always add up to `receiptTotal`. */
export function receiptShares({ parsed, split }: Pick<ReceiptRecord, "parsed" | "split">, memberIds: string[]): Shares {
  return computeShares(parsed, split?.mode ?? "equal", split?.assignments ?? {}, memberIds);
}

/** The split to store after one choice on the receipt screen. */
export function changeSplit(
  { parsed, split }: Pick<ReceiptRecord, "parsed" | "split">,
  change: Partial<Omit<ReceiptSplit, "shares">>,
  memberIds: string[],
): ReceiptSplit {
  const next = { mode: "equal" as const, assignments: {}, ...split, ...change };
  return { ...next, shares: computeShares(parsed, next.mode, next.assignments, memberIds) };
}

/** Put a member on an item or take them off. The last one stays: every item needs at least one person. */
export function toggleMember(
  assignments: Record<number, string[]>,
  itemIndex: number,
  memberId: string,
  memberIds: string[],
): Record<number, string[]> {
  const current = assignments[itemIndex] ?? memberIds;
  const picked = current.includes(memberId) ? current.filter((id) => id !== memberId) : [...current, memberId];
  if (picked.length === 0) return assignments;
  const next = { ...assignments };
  if (picked.length === memberIds.length) delete next[itemIndex];
  else next[itemIndex] = picked;
  return next;
}
