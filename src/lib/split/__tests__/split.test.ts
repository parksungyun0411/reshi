import { describe, expect, it } from "vitest";
import { settle, splitByItems, splitEqual } from "../split";

const sum = (shares: Record<string, number>) => Object.values(shares).reduce((a, b) => a + b, 0);

describe("splitEqual", () => {
  it("splits evenly when divisible", () => {
    expect(splitEqual(900, ["a", "b", "c"])).toEqual({ a: 300, b: 300, c: 300 });
  });

  it("gives leftover yen to the first members", () => {
    expect(splitEqual(1000, ["a", "b", "c"])).toEqual({ a: 334, b: 333, c: 333 });
    expect(splitEqual(1295, ["c", "a", "b"])).toEqual({ c: 432, a: 432, b: 431 });
  });

  it("always sums to the total", () => {
    for (const total of [0, 1, 2, 7, 829, 13394]) {
      for (const members of [["a"], ["a", "b"], ["a", "b", "c"], ["a", "b", "c", "d", "e", "f", "g"]]) {
        expect(sum(splitEqual(total, members))).toBe(total);
      }
    }
  });

  it("handles negative totals and no members", () => {
    expect(splitEqual(-100, ["a", "b", "c"])).toEqual({ a: -34, b: -33, c: -33 });
    expect(splitEqual(0, ["a", "b"])).toEqual({ a: 0, b: 0 });
    expect(splitEqual(500, [])).toEqual({});
  });
});

describe("splitByItems", () => {
  const members = ["a", "b", "c"];

  it("charges each item to its assignees", () => {
    const items = [{ price: 600 }, { price: 300 }, { price: 100 }];
    expect(splitByItems(items, { 0: ["a", "b"], 1: ["c"], 2: ["a"] }, 0, members)).toEqual({ a: 400, b: 300, c: 300 });
  });

  it("shares unassigned items among everyone", () => {
    expect(splitByItems([{ price: 900 }], {}, 0, members)).toEqual({ a: 300, b: 300, c: 300 });
    expect(splitByItems([{ price: 900 }], { 0: [] }, 0, members)).toEqual({ a: 300, b: 300, c: 300 });
  });

  it("ignores unknown member ids in an assignment", () => {
    expect(splitByItems([{ price: 900 }], { 0: ["zzz"] }, 0, members)).toEqual({ a: 300, b: 300, c: 300 });
    expect(splitByItems([{ price: 900 }], { 0: ["a", "zzz"] }, 0, members)).toEqual({ a: 900, b: 0, c: 0 });
  });

  it("prorates tax added on top by item subtotal", () => {
    // family-mart fixture: 763 before tax, 829 after
    const items = [{ price: 150 }, { price: 200 }, { price: 140 }, { price: 273 }];
    const shares = splitByItems(items, { 0: ["a"], 1: ["b"], 2: ["a", "b"], 3: ["c"] }, 66, members);
    expect(sum(shares)).toBe(829);
    // a: 220 -> 239.03, b: 270 -> 293.36, c: 273 -> 296.61
    expect(shares).toEqual({ a: 239, b: 293, c: 297 });
  });

  it("prorates discounts, including negative-price discount items", () => {
    const items = [{ price: 1000 }, { price: -100 }, { price: 500 }];
    const shares = splitByItems(items, { 0: ["a"], 1: ["a"], 2: ["b"] }, -140, ["a", "b"]);
    expect(sum(shares)).toBe(1260);
    expect(shares).toEqual({ a: 810, b: 450 });
  });

  it("keeps the sum exact when items do not divide evenly", () => {
    const shares = splitByItems([{ price: 100 }, { price: 100 }], {}, 0, members);
    expect(sum(shares)).toBe(200);
    expect(shares).toEqual({ a: 67, b: 67, c: 66 });
  });

  it("splits extras equally when there is nothing to prorate against", () => {
    expect(splitByItems([], {}, 300, members)).toEqual({ a: 100, b: 100, c: 100 });
  });

  it("returns nothing without members", () => {
    expect(splitByItems([{ price: 100 }], {}, 0, [])).toEqual({});
  });
});

describe("settle", () => {
  it("returns no transfers when everyone is even", () => {
    expect(settle({ a: 0, b: 0 })).toEqual([]);
    expect(settle({})).toEqual([]);
  });

  it("settles a single payer", () => {
    expect(settle({ a: 600, b: -300, c: -300 })).toEqual([
      { from: "b", to: "a", amount: 300 },
      { from: "c", to: "a", amount: 300 },
    ]);
  });

  it("matches the largest debtor with the largest creditor", () => {
    expect(settle({ a: 500, b: 100, c: -400, d: -200 })).toEqual([
      { from: "c", to: "a", amount: 400 },
      { from: "d", to: "a", amount: 100 },
      { from: "d", to: "b", amount: 100 },
    ]);
  });

  it("uses a single transfer for a matching pair", () => {
    expect(settle({ a: 300, b: -300, c: 0 })).toEqual([{ from: "b", to: "a", amount: 300 }]);
  });

  it("uses at most n-1 transfers and clears every balance", () => {
    const balances = { a: 1234, b: -500, c: -34, d: 300, e: -1000 };
    const transfers = settle(balances);
    expect(transfers.length).toBeLessThanOrEqual(4);
    const after: Record<string, number> = { ...balances };
    for (const t of transfers) {
      after[t.from] += t.amount;
      after[t.to] -= t.amount;
    }
    expect(Object.values(after).every((v) => v === 0)).toBe(true);
  });
});
