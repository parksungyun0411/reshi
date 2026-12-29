import { describe, expect, it } from "vitest";
import { blankReceipt } from "../../edit/receipt-edit";
import type { Category } from "../category";
import { guessCategory } from "../category";
import { totalsByCategory, totalsByDate } from "../stats";

function receipt(store: string, total: number, purchasedAt?: string, category?: Category) {
  return { category, parsed: { ...blankReceipt(), store: { name: store }, totals: { total }, purchasedAt } };
}

describe("guessCategory", () => {
  it.each([
    ["セブン-イレブン 新宿三丁目店", "grocery"],
    ["FamilyMart 渋谷道玄坂店", "grocery"],
    ["ﾌｧﾐﾘｰﾏｰﾄ", "grocery"],
    ["ドン・キホーテ 道頓堀御堂筋店", "shopping"],
    ["マツモトキヨシ 心斎橋南店", "shopping"],
    ["居酒屋 とり吉", "food"],
    ["東横イン 大阪", "lodging"],
    ["JR東日本", "transport"],
    ["京都国立博物館", "activity"],
    ["田中商店 京都駅前店", "etc"],
    ["", "etc"],
  ])("%s -> %s", (store, expected) => {
    expect(guessCategory(store)).toBe(expected);
  });
});

const receipts = [
  receipt("ローソン", 300, "2026-05-04T09:00:00+09:00"),
  receipt("居酒屋 とり吉", 5000, "2026-05-03T20:00:00+09:00"),
  receipt("セブン-イレブン", 700, "2026-05-03"),
  receipt("謎の店", 1000),
  receipt("謎の店", 2000, "2026-05-04", "lodging"),
];

describe("totalsByCategory", () => {
  it("sums per category, largest first, and respects the user's choice", () => {
    expect(totalsByCategory(receipts)).toEqual([
      { key: "food", total: 5000, count: 1 },
      { key: "lodging", total: 2000, count: 1 },
      { key: "etc", total: 1000, count: 1 },
      { key: "grocery", total: 1000, count: 2 },
    ]);
  });
});

describe("totalsByDate", () => {
  it("groups by day with undated receipts last", () => {
    expect(totalsByDate(receipts)).toEqual([
      { key: "2026-05-03", total: 5700, count: 2 },
      { key: "2026-05-04", total: 2300, count: 2 },
      { key: "", total: 1000, count: 1 },
    ]);
  });

  it("returns nothing for a trip without receipts", () => {
    expect(totalsByDate([])).toEqual([]);
  });
});
