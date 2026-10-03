export type Shares = Record<string, number>;

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/**
 * Split an integer yen amount evenly. The leftover yen go one each to the
 * first members in `memberIds` order, so the result is deterministic and
 * always sums to `total`.
 */
export function splitEqual(total: number, memberIds: string[]): Shares {
  const shares: Shares = {};
  if (memberIds.length === 0) return shares;

  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(Math.round(total));
  const base = Math.floor(abs / memberIds.length);
  const remainder = abs % memberIds.length;
  memberIds.forEach((id, i) => {
    // `+ 0` normalizes -0
    shares[id] = sign * (base + (i < remainder ? 1 : 0)) + 0;
  });
  return shares;
}

/** Round fractional shares to integers that sum to `total` (largest remainder, ties by member order). */
function roundShares(exact: number[], total: number): number[] {
  const floors = exact.map((value) => Math.floor(value + 1e-9));
  let leftover = total - floors.reduce((sum, v) => sum + v, 0);
  const order = exact
    .map((value, i) => ({ i, fraction: value - floors[i] }))
    .sort((a, b) => (Math.abs(b.fraction - a.fraction) > 1e-9 ? b.fraction - a.fraction : a.i - b.i));
  for (let k = 0; leftover > 0 && order.length > 0; k++, leftover--) {
    floors[order[k % order.length].i] += 1;
  }
  return floors;
}

/**
 * Split by who had what. `assignments[itemIndex]` lists the members sharing
 * that item; an item with no (valid) assignment is shared by everyone.
 * `sharedExtras` is whatever the receipt total has on top of the item prices
 * (外税 tax, receipt-level discount, rounding) and is prorated by each
 * member's item subtotal. The shares always sum to items + sharedExtras.
 */
export function splitByItems(
  items: { price: number }[],
  assignments: Record<number, string[]>,
  sharedExtras: number,
  memberIds: string[],
): Shares {
  if (memberIds.length === 0) return {};

  const subtotals = memberIds.map(() => 0);
  items.forEach((item, index) => {
    const assigned = (assignments[index] ?? []).filter((id) => memberIds.includes(id));
    const sharers = assigned.length > 0 ? assigned : memberIds;
    for (const id of new Set(sharers)) {
      subtotals[memberIds.indexOf(id)] += item.price / new Set(sharers).size;
    }
  });

  const itemsTotal = items.reduce((sum, item) => sum + item.price, 0);
  const exact = subtotals.map((subtotal) =>
    itemsTotal !== 0 ? subtotal + (sharedExtras * subtotal) / itemsTotal : sharedExtras / memberIds.length,
  );
  const rounded = roundShares(exact, Math.round(itemsTotal + sharedExtras));
  return Object.fromEntries(memberIds.map((id, i) => [id, rounded[i]]));
}

/**
 * Turn balances (positive = is owed money, negative = owes money) into a
 * transfer list by repeatedly matching the largest debtor with the largest
 * creditor. This yields at most n-1 transfers; the true minimum is NP-hard
 * and not worth it for a handful of travel companions.
 */
export function settle(balances: Shares): Transfer[] {
  const byAmountThenId = (a: { id: string; amount: number }, b: { id: string; amount: number }) =>
    b.amount - a.amount || a.id.localeCompare(b.id);
  const entries = Object.entries(balances).map(([id, amount]) => ({ id, amount: Math.round(amount) }));
  const creditors = entries.filter((e) => e.amount > 0).sort(byAmountThenId);
  const debtors = entries
    .filter((e) => e.amount < 0)
    .map((e) => ({ id: e.id, amount: -e.amount }))
    .sort(byAmountThenId);

  const transfers: Transfer[] = [];
  while (creditors.length > 0 && debtors.length > 0) {
    const creditor = creditors[0];
    const debtor = debtors[0];
    const amount = Math.min(creditor.amount, debtor.amount);
    transfers.push({ from: debtor.id, to: creditor.id, amount });
    creditor.amount -= amount;
    debtor.amount -= amount;
    if (creditor.amount === 0) creditors.shift();
    if (debtor.amount === 0) debtors.shift();
    creditors.sort(byAmountThenId);
    debtors.sort(byAmountThenId);
  }
  return transfers;
}
