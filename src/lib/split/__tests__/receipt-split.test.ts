import { describe, expect, it } from "vitest";
import { applyDraft, toDraft } from "../../edit/receipt-edit";
import donki from "../../ocr/fixtures/donki.json";
import familyMart from "../../ocr/fixtures/family-mart.json";
import matsumotoKiyoshi from "../../ocr/fixtures/matsumoto-kiyoshi.json";
import izakaya from "../../ocr/fixtures/restaurant-izakaya.json";
import sevenEleven from "../../ocr/fixtures/seven-eleven.json";
import { parseReceipt } from "../../parser/receipt-parser";
import {
  changeSplit,
  computeShares,
  countUnreadTotals,
  receiptShares,
  receiptTotal,
  toggleMember,
} from "../receipt-split";

const sum = (shares: Record<string, number>) => Object.values(shares).reduce((a, b) => a + b, 0);

describe("countUnreadTotals", () => {
  it("counts the receipts whose total is worked out from the items", () => {
    const parsed = parseReceipt(familyMart);
    const unread = { ...parsed, totals: { ...parsed.totals, total: undefined } };
    expect(countUnreadTotals([])).toBe(0);
    expect(countUnreadTotals([{ parsed }, { parsed: unread }, { parsed: unread }])).toBe(2);
    expect(countUnreadTotals([{ parsed: { ...parsed, totals: { total: 0 } } }])).toBe(0);
  });
});

describe("receiptTotal", () => {
  it("uses the printed total", () => {
    expect(receiptTotal(parseReceipt(familyMart))).toBe(829);
  });

  it.each([
    [{}, 763],
    [{ tax: 66, taxIncluded: false }, 829],
    [{ tax: 66, taxIncluded: true }, 763],
    [{ tax: 66 }, 763],
    [{ discount: -100 }, 663],
    [{ tax: 66, taxIncluded: false, discount: -100 }, 729],
  ])("works the total out from the items when none was read: %j", (totals, expected) => {
    const parsed = parseReceipt(familyMart);
    expect(receiptTotal({ ...parsed, totals })).toBe(expected);
  });
});

describe("computeShares", () => {
  it("splits the total equally in equal mode", () => {
    expect(computeShares(parseReceipt(familyMart), "equal", { 0: ["a"] }, ["a", "b"])).toEqual({ a: 415, b: 414 });
  });

  it("prorates tax on top of tax-excluded item prices", () => {
    const shares = computeShares(parseReceipt(familyMart), "items", { 3: ["b"] }, ["a", "b"]);
    expect(sum(shares)).toBe(829);
    // a: 245 of 763, b: 245 + 273
    expect(shares).toEqual({ a: 266, b: 563 });
  });

  it.each(Object.entries({ donki, familyMart, izakaya, matsumotoKiyoshi, sevenEleven }))(
    "hands out exactly the total after every kind of edit: %s",
    (_, fixture) => {
      const members = ["a", "b", "c"];
      const parsed = parseReceipt(fixture);
      const split = { mode: "items" as const, assignments: { 0: ["a"], 1: ["b", "c"] }, shares: {} };
      const receipt = { parsed, translated: {}, split };
      for (const mode of ["equal", "items"] as const) {
        for (const clearTotal of [false, true]) {
          for (const change of [
            () => {},
            (draft: ReturnType<typeof toDraft>) => draft.items.pop(),
            (draft: ReturnType<typeof toDraft>) => draft.items.shift(),
            (draft: ReturnType<typeof toDraft>) => (draft.items[0].price = "101"),
            (draft: ReturnType<typeof toDraft>) => (draft.amounts.discount = "77"),
          ]) {
            const draft = toDraft(receipt);
            change(draft);
            if (clearTotal) draft.amounts.total = "";
            const result = applyDraft({ ...receipt, split: { ...split, mode } }, draft, members);
            if (clearTotal && fixture === izakaya) {
              // one line of it is unreadable, so its items never added up to the printed total
              expect(result).toMatchObject({ ok: false, error: expect.stringContaining("합계를 입력") });
              continue;
            }
            if (!result.ok) throw new Error(result.error);
            const shares = result.changes.split?.shares ?? {};
            expect(Object.values(shares).every(Number.isInteger)).toBe(true);
            expect(sum(shares)).toBe(receiptTotal(result.changes.parsed));
          }
        }
      }
    },
  );

  it("charges a discount line to whoever took the product above it", () => {
    const parsed = parseReceipt(matsumotoKiyoshi);
    // index 2 = パブロン 1,628, index 3 = 値引 -163; everything else stays shared
    const shares = computeShares(parsed, "items", { 2: ["a"] }, ["a", "b"]);
    const shared = 13394 - (1628 - 163);
    expect(sum(shares)).toBe(13394);
    expect(shares.b).toBe(Math.floor(shared / 2));
    expect(shares.a).toBe(13394 - shares.b);
  });
});

describe("receiptShares", () => {
  it("adds up to the total even when the stored shares were worked out differently", () => {
    const parsed = { ...parseReceipt(familyMart), totals: { tax: 66, taxIncluded: false } };
    const split = { mode: "equal" as const, assignments: {}, shares: { a: 382, b: 381 } };
    expect(receiptShares({ parsed, split }, ["a", "b"])).toEqual({ a: 415, b: 414 });
  });
});

describe("changeSplit", () => {
  const parsed = parseReceipt(familyMart);
  const members = ["a", "b", "c"];

  it("starts from an equal split and changes only what was chosen", () => {
    const first = changeSplit({ parsed }, { paidBy: "b" }, members);
    expect(first).toEqual({
      mode: "equal",
      paidBy: "b",
      assignments: {},
      shares: computeShares(parsed, "equal", {}, members),
    });
    const second = changeSplit({ parsed, split: first }, { mode: "items", assignments: { 0: ["a"] } }, members);
    expect(second).toMatchObject({ mode: "items", paidBy: "b", assignments: { 0: ["a"] } });
    expect(sum(second.shares)).toBe(829);
    expect(changeSplit({ parsed, split: second }, { paidBy: undefined }, members).paidBy).toBeUndefined();
  });
});

describe("toggleMember", () => {
  const members = ["a", "b", "c"];

  it("takes members off an item one after another, but not the last one", () => {
    const one = toggleMember({ 1: ["c"] }, 0, "a", members);
    expect(one).toEqual({ 0: ["b", "c"], 1: ["c"] });
    const two = toggleMember(one, 0, "b", members);
    expect(two).toEqual({ 0: ["c"], 1: ["c"] });
    expect(toggleMember(two, 0, "c", members)).toEqual(two);
  });

  it("drops the entry once everybody is back", () => {
    expect(toggleMember({ 0: ["a", "b"] }, 0, "c", members)).toEqual({});
  });
});
