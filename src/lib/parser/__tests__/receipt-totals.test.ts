import { describe, expect, it } from "vitest";
import { applyDraft, toDraft } from "../../edit/receipt-edit";
import { parseReceipt } from "../receipt-parser";
import type { ParsedReceipt, ParsedTotals } from "../types";

/**
 * How the 小計, tax and 合計 lines are printed, one receipt per row. No real receipts: the rows combine lines that are
 * there or missing, the tax before or after the 合計, 税抜/税込/内税/外税, 8% with 10%, and reference lines in brackets.
 */

/** 300 at 8% and 200 at 10%: 500, tax 24 + 20, 544 to pay. */
const EXCLUDED = ["おにぎり ¥300", "ボールペン ¥200"];
/** The same purchase with the tax in the prices. */
const INCLUDED = ["おにぎり ¥324", "ボールペン ¥220"];
/** おにぎり without the tax, ボールペン with it: 520, and 24 on top. */
const MIXED = ["おにぎり ¥300", "ボールペン ¥220"];

const SOTO = ["外税 8% ¥24", "外税 10% ¥20"];
const UCHI = ["内税 8% ¥24", "内税 10% ¥20"];
const PLAIN = ["消費税 8% ¥24", "消費税 10% ¥20"];
const SUMMARY = ["(税率 8%対象 ¥324)", "(内消費税等 8% ¥24)", "(税率 10%対象 ¥220)", "(内消費税等 10% ¥20)"];
const TWO_SUBTOTALS = ["小計(税抜 8%) ¥300", "消費税等( 8%) ¥24", "小計(税抜10%) ¥200", "消費税等(10%) ¥20"];
const REFERENCE = ["(税抜合計 ¥500)", "(内消費税等 ¥44)"];

const RATES = { taxByRate: { 8: 24, 10: 20 } };
const onTop = { subtotal: 500, tax: 44, taxIncluded: false };
const inside = { subtotal: 544, tax: 44, taxIncluded: true };
/** Nothing on the receipt tells whether the prices include the tax, or the tax was not read. */
const unknown = { tax: 44, taxIncluded: undefined };
const unread = { tax: undefined, taxIncluded: false };

const NO_TOTAL = "합계 금액을 찾지 못했습니다.";
const NO_SUM = "소계/합계를 찾지 못해 품목 합계를 검증하지 못했습니다.";
const DISAGREE = "소계와 소비세를 더한 값이 합계와 다릅니다.";

/** `filled`: what an emptied total is filled with, or "ask" when the user has to type it. */
type Row = [name: string, items: string[], lines: string[], totals: Partial<ParsedTotals>, filled: number | "ask", warnings?: string[]];

const PRICES_WITHOUT_TAX: Row[] = [
  // 小計, tax and 合計
  ["税抜 subtotals per rate", EXCLUDED, [...TWO_SUBTOTALS, "合計 ¥544"], onTop, 544],
  ["税抜 subtotals per rate, the same 内消費税 twice", EXCLUDED, ["小計(税抜8%) ¥300", "小計(税抜10%) ¥200", "合計 ¥544 (内消費税等 ¥44)", "(内消費税等 ¥44)"], onTop, 544],
  ["税抜 subtotals per rate, 内消費税 summary", EXCLUDED, [...TWO_SUBTOTALS, "合計 ¥544", ...SUMMARY], onTop, 544],
  ["小計(税抜), 消費税 per rate", EXCLUDED, ["小計(税抜) ¥500", ...PLAIN, "合計(税込) ¥544"], { ...onTop, ...RATES }, 544],
  ["小計(税抜), 内消費税 summary only", EXCLUDED, ["小計(税抜) ¥500", "合計(税込) ¥544", ...SUMMARY], onTop, 544],
  ["小計(税別), one 消費税等", EXCLUDED, ["小計(税別) ¥500", "消費税等 ¥44", "合計 ¥544", "(内消費税等 ¥44)"], onTop, 544],
  ["外税 per rate with 対象", EXCLUDED, ["小計 ¥500", "(8%対象 ¥300)", SOTO[0], "(10%対象 ¥200)", SOTO[1], "合計 ¥544"], { ...onTop, ...RATES }, 544],
  ["外税対象額, 外税額", EXCLUDED, ["小計 ¥500", "外税8%対象額 ¥300", "外税額 8% ¥24", "外税10%対象額 ¥200", "外税額 10% ¥20", "合計 ¥544"], onTop, 544],
  ["外税, 内消費税 summary", EXCLUDED, ["小計 ¥500", ...SOTO, "合計 ¥544", ...SUMMARY], onTop, 544],
  ["外税, empty 内税", EXCLUDED, ["小計 ¥500", ...SOTO, "内税 ¥0", "合計 ¥544"], onTop, 544],
  ["外税, the sum of both, 内消費税 summary", EXCLUDED, ["小計 ¥500", ...SOTO, "外税合計 ¥44", "合計 ¥544", "(内消費税等 ¥44)"], { ...onTop, ...RATES }, 544],
  ["外税, 税抜合計 reference", EXCLUDED, ["小計 ¥500", ...SOTO, "合計 ¥544", ...REFERENCE], onTop, 544],
  ["外税 after the 合計", EXCLUDED, ["小計 ¥500", "合計 ¥544", ...SOTO], onTop, 544],
  ["対象 and 外税 on one line", EXCLUDED, ["小計 ¥500", "(8%対象 ¥300 外税 ¥24)", "(10%対象 ¥200 外税 ¥20)", "合計 ¥544"], onTop, 544],
  ["both 対象 before one 外税", EXCLUDED, ["小計 ¥500", "8%対象 ¥300", "10%対象 ¥200", "外税 ¥44", "合計 ¥544"], { ...onTop, taxByRate: undefined }, 544],
  ["both 対象 before both 消費税", EXCLUDED, ["小計 ¥500", "10%対象 ¥200", "8%対象 ¥300", "消費税 ¥20", "消費税 ¥24", "合計 ¥544"], { ...onTop, ...RATES }, 544],
  ["plain 消費税 that adds up", EXCLUDED, ["小計 ¥500", "消費税 ¥44", "合計 ¥544"], onTop, 544],
  ["plain 消費税 after the 合計", EXCLUDED, ["小計 ¥500", "合計 ¥544", "(消費税等 ¥44)"], onTop, 544],
  ["合計(税抜), 合計(税込)", EXCLUDED, ["合計(税抜) ¥500", ...PLAIN, "合計(税込) ¥544"], onTop, 544],
  ["本体合計", EXCLUDED, ["本体合計 ¥500", "消費税 ¥44", "合計 ¥544"], onTop, 544],
  ["税抜計, 税込計", EXCLUDED, ["税抜計 ¥500", "消費税及び地方消費税 ¥44", "税込計 ¥544"], onTop, 544],
  ["合計 before the tax, 総合計 after it", EXCLUDED, ["合計 ¥500", ...SOTO, "総合計 ¥544"], onTop, 544],
  ["小計(外税), 合計(内税)", EXCLUDED, ["小計(外税) ¥500", "消費税 ¥44", "合計(内税) ¥544"], onTop, 544],
  ["税抜 and 税込 after the amounts", EXCLUDED, ["小計 ¥500(税抜)", "消費税等 ¥44", "合計 ¥544(税込)"], onTop, 544],
  ["discount before the tax", EXCLUDED, ["小計 ¥500", "値引 -100", "外税 10% ¥40", "合計 ¥440"], { subtotal: 500, discount: -100, tax: 40, taxIncluded: false, total: 440 }, 440],
  // no 小計
  ["no 小計: 外税 per rate", EXCLUDED, [...SOTO, "合計 ¥544"], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: 外税 with 対象", EXCLUDED, ["8%対象 ¥300", SOTO[0], "10%対象 ¥200", SOTO[1], "合計 ¥544"], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: 対象 and 外税 on one line", EXCLUDED, ["(8%対象 ¥300 外税 ¥24)", "(10%対象 ¥200 外税 ¥20)", "合計 ¥544"], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: one 消費税", EXCLUDED, ["消費税 ¥44", "合計 ¥544"], { ...unknown, taxIncluded: false }, 544],
  ["no 小計: 消費税 per rate", EXCLUDED, [...PLAIN, "合計(税込) ¥544"], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: 税抜金額", EXCLUDED, ["税抜金額 ¥500", "消費税額 ¥44", "税込合計 ¥544"], { ...unknown, taxIncluded: false }, 544],
  ["no 小計: 外税 after the 合計", EXCLUDED, ["合計 ¥544", ...SOTO], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: 消費税 after the 合計", EXCLUDED, ["合計 ¥544", "消費税等 ¥44"], { ...unknown, taxIncluded: false }, 544],
  ["no 小計: 内消費税 summary only", EXCLUDED, ["合計 ¥544", ...SUMMARY], { ...unknown, ...RATES, taxIncluded: false }, 544],
  ["no 小計: (内税) after the 合計", EXCLUDED, ["合計 ¥544", "(内税 ¥44)"], { ...unknown, taxIncluded: false }, 544],
  ["no 小計: 内消費税 on the 合計 line", EXCLUDED, ["合計 ¥544 (内消費税等 ¥44)"], { ...unknown, taxIncluded: false }, 544],
  ["no 小計: 税抜合計 reference", EXCLUDED, ["合計 ¥544", ...REFERENCE], onTop, 544],
  // no 合計
  ["no 合計: 外税", EXCLUDED, ["小計 ¥500", ...SOTO], { ...onTop, total: undefined }, 544, [NO_TOTAL]],
  ["no 合計: 小計(税抜)", EXCLUDED, ["小計(税抜) ¥500", "消費税 ¥44"], { ...onTop, total: undefined }, 544, [NO_TOTAL]],
  ["no 合計: plain 消費税", EXCLUDED, ["小計 ¥500", "消費税 ¥44"], { ...unknown, total: undefined }, "ask", [NO_TOTAL]],
  ["no 合計: 内消費税", EXCLUDED, ["小計 ¥500", "(内消費税等 ¥44)"], { ...unknown, total: undefined }, "ask", [NO_TOTAL]],
  ["no 合計: no tax either", EXCLUDED, ["小計(税抜) ¥500"], { ...unread, subtotal: 500, total: undefined }, "ask", [NO_TOTAL]],
  ["no 小計, no 合計: 外税", EXCLUDED, SOTO, { ...unknown, ...RATES, taxIncluded: false, total: undefined }, 544, [NO_SUM, NO_TOTAL]],
  ["no 小計, no 合計: plain 消費税", EXCLUDED, ["消費税 ¥44"], { ...unknown, total: undefined }, "ask", [NO_SUM, NO_TOTAL]],
  // no tax
  ["no tax: 小計", EXCLUDED, ["小計 ¥500", "合計 ¥544"], { ...unread, subtotal: 500 }, "ask"],
  ["no tax: 小計(税抜)", EXCLUDED, ["小計(税抜) ¥500", "合計 ¥544"], { ...unread, subtotal: 500 }, "ask"],
  ["no tax: 合計 only", EXCLUDED, ["合計 ¥544"], unread, "ask"],
  ["no tax: 合計(税込) only", EXCLUDED, ["合計(税込) ¥544"], unread, "ask"],
  ["no tax: 外税 without an amount", EXCLUDED, ["外税", "合計 ¥544"], unread, "ask"],
  // the 合計 leaves out the 外税 printed under it
  ["外税 not in the 合計", EXCLUDED, ["合計 ¥500", ...SOTO], { tax: 44, taxIncluded: false, total: 500 }, 544, [DISAGREE]],
];

const PRICES_WITH_TAX: Row[] = [
  ["小計(税込), 内消費税", INCLUDED, ["小計(税込) ¥544", "合計 ¥544", ...SUMMARY], inside, 544],
  ["subtotals with the tax per rate", INCLUDED, ["小計(税込 8%) ¥324", "小計(税込10%) ¥220", "合計 ¥544", ...SUMMARY], inside, 544],
  ["内税 per rate", INCLUDED, ["小計 ¥544", ...UCHI, "合計 ¥544"], { ...inside, ...RATES }, 544],
  ["内税 per rate, empty 外税", INCLUDED, ["小計 ¥544", "外税 ¥0", ...UCHI, "合計 ¥544"], { ...inside, ...RATES }, 544],
  ["対象 and 内消費税 on one line", INCLUDED, ["小計 ¥544", "合計 ¥544", "(8%対象 ¥324 内消費税等 ¥24)", "(10%対象 ¥220 内消費税等 ¥20)"], inside, 544],
  ["内税 with 税抜対象額", INCLUDED, ["小計 ¥544", "(税抜8%対象額 ¥300)", UCHI[0], "(税抜10%対象額 ¥200)", UCHI[1], "合計 ¥544"], inside, 544],
  ["both 対象 before both 消費税, ¥ and 円", INCLUDED, ["小計 ¥544", "8%対象 ¥324", "10%対象 220円", "消費税 ¥24", "消費税 20円", "合計 ¥544"], { ...inside, ...RATES }, 544],
  ["both 対象 before one 内消費税", INCLUDED, ["小計 ¥544", "合計 ¥544", "10%対象 ¥220", "8%対象 ¥324", "内消費税等 ¥44"], { ...inside, taxByRate: undefined }, 544],
  ["both 対象 before both 内消費税", INCLUDED, ["小計 ¥544", "合計 ¥544", "10%対象 ¥220", "8%対象 ¥324", "内消費税等 ¥20", "内消費税等 ¥24"], { ...inside, ...RATES }, 544],
  ["plain 消費税 before the 合計", INCLUDED, ["小計 ¥544", "消費税等 ¥44", "合計 ¥544"], inside, 544],
  ["plain 消費税 after the 合計", INCLUDED, ["小計 ¥544", "合計 ¥544", "消費税等 ¥44"], inside, 544],
  ["税抜合計 reference", INCLUDED, ["小計 ¥544", "合計 ¥544", ...REFERENCE], inside, 544],
  ["本体合計 reference", INCLUDED, ["小計 ¥544", "合計 ¥544", "(本体合計 ¥500)", "(消費税等 ¥44)"], inside, 544],
  ["小計(税抜) worked out from the prices", INCLUDED, ["小計(税抜) ¥500", "消費税 ¥44", "合計 ¥544"], { tax: 44, taxIncluded: true }, 544],
  ["小計(内税), 合計(内税)", INCLUDED, ["小計(内税) ¥544", "合計(内税) ¥544", "(内消費税等 ¥44)"], inside, 544],
  ["税込 after the amounts", ["おにぎり ¥324(税込)", "ボールペン ¥220(税込)"], ["合計 ¥544(税込)", "(内消費税等 ¥44)"], { ...unknown, taxIncluded: true }, 544],
  ["(内税) in the item lines", ["おにぎり(内税) ¥324", "ボールペン(内税) ¥220"], ["小計 ¥544", "合計 ¥544", ...UCHI], inside, 544],
  ["内税 between the name and the price", ["おにぎり 内税 ¥324", "ボールペン 内税 ¥220"], ["合計 ¥544", "内税 ¥44"], { ...unknown, taxIncluded: true }, 544],
  ["the tax of each item", ["おにぎり ¥324 (内税 ¥24)", "ボールペン ¥220 (内税 ¥20)"], ["合計 ¥544", "(内税 ¥44)"], { ...unknown, taxIncluded: true }, 544],
  ["税抜計, 税込計", INCLUDED, ["小計 ¥544", "税込計 ¥544", "(税抜計 ¥500)", "(消費税額 ¥44)"], inside, 544],
  ["税込合計 per rate", INCLUDED, ["8%税込合計 ¥324", "10%税込合計 ¥220", "合計 ¥544", ...UCHI], { ...unknown, ...RATES, taxIncluded: true }, 544],
  ["discount", INCLUDED, ["小計 ¥544", "値引 -100", "合計 ¥444", "(内消費税等 ¥36)"], { subtotal: 544, discount: -100, tax: 36, taxIncluded: true, total: 444 }, 444],
  // no 小計
  ["no 小計: 内税 before the 合計", INCLUDED, [...UCHI, "合計 ¥544"], { ...unknown, ...RATES, taxIncluded: true }, 544],
  ["no 小計: 消費税 before the 合計", INCLUDED, ["消費税等 ¥44", "合計 ¥544"], { ...unknown, taxIncluded: true }, 544],
  ["no 小計: 内消費税 summary", INCLUDED, ["合計 ¥544", ...SUMMARY], { ...unknown, ...RATES, taxIncluded: true }, 544],
  ["no 小計: 内消費税 on the 合計 line", INCLUDED, ["合計 ¥544 (内消費税等 ¥44)"], { ...unknown, taxIncluded: true }, 544],
  ["no 小計: 消費税 after the 合計", INCLUDED, ["合計(税込) ¥544", "消費税等 ¥44"], { ...unknown, taxIncluded: true }, 544],
  ["no 小計: 税抜合計 reference", INCLUDED, ["合計 ¥544", ...REFERENCE], { ...unknown, subtotal: undefined, taxIncluded: true }, 544],
  // no 合計
  ["no 合計: 小計(税込)", INCLUDED, ["小計(税込) ¥544", "(内消費税等 ¥44)"], { ...inside, total: undefined }, 544, [NO_TOTAL]],
  ["no 合計: 内消費税", INCLUDED, ["小計 ¥544", "(内消費税等 ¥44)"], { ...unknown, total: undefined }, "ask", [NO_TOTAL]],
  ["no 合計: plain 消費税", INCLUDED, ["小計 ¥544", "消費税等 ¥44"], { ...unknown, total: undefined }, "ask", [NO_TOTAL]],
  ["no 小計, no 合計: 内税", INCLUDED, UCHI, { ...unknown, ...RATES, total: undefined }, "ask", [NO_SUM, NO_TOTAL]],
  // no tax
  ["no tax: 小計", INCLUDED, ["小計 ¥544", "合計 ¥544"], { subtotal: 544, tax: undefined }, 544],
  ["no tax: 合計(税込)", INCLUDED, ["合計(税込) ¥544"], { tax: undefined, taxIncluded: true }, 544],
  ["no tax: 税抜合計 reference", INCLUDED, ["合計 ¥544", "(税抜合計 ¥500)"], { subtotal: undefined, tax: undefined }, 544],
];

const ONE_RATE: Row[] = [
  ["外税 10%", EXCLUDED, ["小計 ¥500", "外税 10% ¥50", "合計 ¥550"], { subtotal: 500, tax: 50, taxIncluded: false, total: 550 }, 550],
  ["外税 10%, no 小計", EXCLUDED, ["外税 10% ¥50", "合計 ¥550"], { tax: 50, taxIncluded: false, total: 550 }, 550],
  ["消費税 10%, no 小計", EXCLUDED, ["消費税(10%) ¥50", "合計 ¥550"], { tax: 50, taxIncluded: false, total: 550 }, 550],
  ["no tax", EXCLUDED, ["合計 ¥550"], { ...unread, total: 550 }, "ask"],
  ["内消費税 10%", ["おにぎり ¥330", "ボールペン ¥220"], ["小計 ¥550", "合計 ¥550", "(10%対象 ¥550)", "(内消費税等 ¥50)"], { subtotal: 550, tax: 50, taxIncluded: true, total: 550 }, 550],
  ["税抜合計 reference", ["おにぎり ¥600", "ビール ¥500"], ["小計 ¥1,100", "合計 ¥1,100", "(税抜合計 ¥1,000)", "(内消費税 ¥100)"], { subtotal: 1100, tax: 100, taxIncluded: true, total: 1100 }, 1100],
];

const BOTH_KINDS_OF_PRICES: Row[] = [
  ["外税 8%, 内税 10%", MIXED, ["小計 ¥520", SOTO[0], UCHI[1], "合計 ¥544"], { ...unknown, ...RATES, subtotal: 520 }, "ask"],
  ["外税 8%, 内税 10%, no 小計", MIXED, [SOTO[0], UCHI[1], "合計 ¥544"], { ...unknown, ...RATES }, "ask"],
  ["外税 8%, 内消費税 summary", MIXED, ["小計 ¥520", SOTO[0], "合計 ¥544", ...SUMMARY], { ...unknown, ...RATES, subtotal: 520 }, "ask"],
  ["外税 without a rate", MIXED, ["小計 ¥520", "外税 ¥24", "合計 ¥544", "(内消費税等 ¥44)"], { subtotal: 520, tax: 24, taxIncluded: false }, 544],
  ["no tax", MIXED, ["小計 ¥520", "合計 ¥544"], { ...unread, subtotal: 520 }, "ask"],
];

const read = (items: string[], lines: string[]) => {
  const texts = ["ファミリーマート", "2024/06/12 08:05", ...items, ...lines, "クレジット"];
  return parseReceipt({
    fullText: texts.join("\n"),
    lines: texts.map((text, i) => ({ text, bbox: { x0: 0, y0: i * 40, x1: 500, y1: i * 40 + 30 }, words: [] })),
  });
};

/** What the edit screen fills in when the total is emptied. */
const fill = (parsed: ParsedReceipt): number | "ask" => {
  const receipt = { parsed, translated: {} };
  const draft = toDraft(receipt);
  draft.amounts.total = "";
  const result = applyDraft(receipt, draft, []);
  return result.ok ? result.changes.parsed.totals.total! : "ask";
};

describe.each([
  ["prices without the tax", PRICES_WITHOUT_TAX],
  ["prices with the tax", PRICES_WITH_TAX],
  ["one tax rate", ONE_RATE],
  ["prices with and without the tax", BOTH_KINDS_OF_PRICES],
])("printed totals: %s", (_, rows) => {
  it.each(rows)("%s", (_name, items, lines, totals, filled, warnings = []) => {
    const receipt = read(items, lines);
    const expected: Partial<ParsedTotals> = { total: 544, ...totals };
    const actual = Object.fromEntries(Object.keys(expected).map((key) => [key, receipt.totals[key as keyof ParsedTotals]]));
    expect(receipt.items.map((item) => `¥${item.price}`)).toEqual(items.map((line) => /¥\d+/.exec(line)?.[0]));
    expect(actual).toEqual(expected);
    expect(receipt.warnings).toEqual(warnings);
    expect(fill(receipt)).toBe(filled);
  });
});

describe("printed totals: the rate is next to the amount it is charged on", () => {
  /** 278 at 8% and 220 at 10% with the tax, 258 and 200 without. The tax is 20 for both, 40 in all. */
  const BASES: [string, "with tax" | "without tax" | "as the items"][] = [
    ["R%対象", "as the items"],
    ["R%対象額", "as the items"],
    ["R%対象計", "as the items"],
    ["R%課税対象額", "as the items"],
    ["税率R%", "as the items"],
    ["R%", "as the items"],
    ["小計(R%)", "as the items"],
    ["R%小計", "as the items"],
    ["R%税込", "with tax"],
    ["税込R%", "with tax"],
    ["R%税込対象額", "with tax"],
    ["R%税込合計", "with tax"],
    ["小計(税込R%)", "with tax"],
    ["R%税抜", "without tax"],
    ["税抜R%", "without tax"],
    ["R%税抜対象額", "without tax"],
    ["本体(R%)", "without tax"],
    ["小計(税抜R%)", "without tax"],
  ];
  const TAXES = ["内消費税", "内消費税等", "うち消費税", "内税", "内税額", "外税", "外税額", "消費税", "消費税等", "消費税額", "税額", "税"];
  const LAYOUTS: Record<string, (bases: string[], tax: string) => string[]> = {
    "one line": (bases, tax) => bases.map((base) => `${base} ${tax} ¥20`),
    "one line in brackets": (bases, tax) => bases.map((base) => `(${base} ${tax} ¥20)`),
    "two lines": (bases, tax) => bases.flatMap((base) => [base, `${tax} ¥20`]),
    "two lines in brackets": (bases, tax) => bases.flatMap((base) => [`(${base})`, `(${tax} ¥20)`]),
    "both, then the taxes": (bases, tax) => [...bases, `${tax} ¥20`, `${tax} ¥20`],
    "both, then one tax": (bases, tax) => [...bases, `${tax} ¥40`],
  };

  it.each(Object.keys(LAYOUTS))("%s", (layout) => {
    const wrong: string[] = [];
    for (const included of [false, true]) {
      const prices = included ? [278, 220] : [258, 200];
      for (const [base, side] of BASES) {
        const amounts = side === "with tax" ? [278, 220] : side === "without tax" ? [258, 200] : prices;
        const bases = [8, 10].map((rate, i) => `${base.replace("R", String(rate))} ¥${amounts[i]}`);
        for (const tax of TAXES) {
          const taxLines = LAYOUTS[layout](bases, tax);
          for (const subtotal of [[], [`小計 ¥${prices[0] + prices[1]}`]]) {
            for (const lines of [[...taxLines, "合計 ¥498"], ["合計 ¥498", ...taxLines]]) {
              // the tax is in the prices, or added before the 合計: the label has to agree
              if (tax.startsWith("外") ? included : /^[内う]/.test(tax) && !included && lines[0] !== "合計 ¥498") continue;
              const receipt = read([`牛乳 ¥${prices[0]}`, `洗剤 ¥${prices[1]}`], [...subtotal, ...lines]);
              const { total, tax: read40, taxIncluded } = receipt.totals;
              if (total === 498 && read40 === 40 && taxIncluded === included && receipt.warnings.length === 0 && fill(receipt) === 498) continue;
              wrong.push([...subtotal, ...lines].join(" / "));
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("printed totals: every combination of the lines", () => {
  const SUBTOTALS = {
    none: () => [],
    plain: (sum: number) => [`小計 ¥${sum}`],
    noted: (sum: number) => [`小計(${sum === 500 ? "税抜" : "税込"}) ¥${sum}`],
    perRate: (sum: number) => (sum === 500 ? ["小計(税抜8%) ¥300", "小計(税抜10%) ¥200"] : ["小計(税込8%) ¥324", "小計(税込10%) ¥220"]),
  };
  const TAXES = {
    none: () => [],
    one: () => ["消費税等 ¥44"],
    perRate: () => PLAIN,
    label: (sum: number) => (sum === 500 ? SOTO : UCHI),
    oneLabel: (sum: number) => [sum === 500 ? "外税 ¥44" : "内税 ¥44"],
    bases: (sum: number) => (sum === 500 ? ["(8%対象 ¥300)", "外税 ¥24", "(10%対象 ¥200)", "外税 ¥20"] : ["(8%対象 ¥324)", "内税 ¥24", "(10%対象 ¥220)", "内税 ¥20"]),
    oneLine: (sum: number) => (sum === 500 ? ["(8%対象 ¥300 外税 ¥24)", "(10%対象 ¥200 外税 ¥20)"] : ["(8%対象 ¥324 内税 ¥24)", "(10%対象 ¥220 内税 ¥20)"]),
  };
  const TOTALS = { none: "", plain: "合計 ¥544", noted: "合計(税込) ¥544", amountNoted: "合計 ¥544(税込)" };
  const REFERENCES = { none: [], sums: REFERENCE, before: ["(税抜合計 ¥500)"], summary: SUMMARY, one: ["(内消費税等 ¥44)"] };

  const receipts = [EXCLUDED, INCLUDED].flatMap((items) =>
    Object.entries(SUBTOTALS).flatMap(([subtotal, subtotalLines]) =>
      Object.entries(TAXES).flatMap(([tax, taxLines]) =>
        Object.entries(TOTALS).flatMap(([total, totalLine]) =>
          Object.entries(REFERENCES).flatMap(([reference, referenceLines]) =>
            (tax === "none" ? [""] : ["before", "after"]).map((position) => {
              const sum = items === EXCLUDED ? 500 : 544;
              const taxes = taxLines(sum);
              return {
                name: [sum === 500 ? "税抜 prices" : "税込 prices", `小計 ${subtotal}`, `tax ${tax} ${position}`, `合計 ${total}`, `reference ${reference}`].join(", "),
                items,
                lines: [...subtotalLines(sum), ...(position === "after" ? [totalLine, ...taxes] : [...taxes, totalLine]), ...referenceLines].filter(Boolean),
                included: sum === 544,
                taxPrinted: tax !== "none" || !["none", "before"].includes(reference),
                totalPrinted: total !== "none",
              };
            }),
          ),
        ),
      ),
    ),
  );

  it("reads what is printed, and never fills in a wrong total", () => {
    const wrong = receipts.filter(({ items, lines, included, taxPrinted, totalPrinted }) => {
      const receipt = read(items, lines);
      const { total, tax, taxIncluded } = receipt.totals;
      const filled = fill(receipt);
      return !(
        total === (totalPrinted ? 544 : undefined) &&
        tax === (taxPrinted ? 44 : undefined) &&
        (!taxPrinted || taxIncluded === undefined || taxIncluded === included) &&
        (totalPrinted ? receipt.warnings.length === 0 : receipt.warnings.includes(NO_TOTAL)) &&
        (filled === 544 || (filled === "ask" && !(taxPrinted && totalPrinted)))
      );
    });
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  it("warns about a misread total, and does not fill in a wrong one either", () => {
    const wrong = receipts.filter(({ items, lines, totalPrinted }) => {
      if (!totalPrinted) return false;
      const receipt = read(items, lines.map((line) => (line.startsWith("合計") ? line.replace("544", "844") : line)));
      return !(
        receipt.totals.total === 844 &&
        receipt.warnings.length > 0 &&
        [544, "ask"].includes(fill(receipt))
      );
    });
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });
});
