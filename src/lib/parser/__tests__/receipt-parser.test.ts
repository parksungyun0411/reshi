import { describe, expect, it } from "vitest";
import donki from "../../ocr/fixtures/donki.json";
import familyMart from "../../ocr/fixtures/family-mart.json";
import matsumotoKiyoshi from "../../ocr/fixtures/matsumoto-kiyoshi.json";
import izakaya from "../../ocr/fixtures/restaurant-izakaya.json";
import sevenEleven from "../../ocr/fixtures/seven-eleven.json";
import type { OcrResult } from "../../ocr/types";
import { receiptTotal } from "../../split/receipt-split";
import { normalizeText } from "../normalize";
import { parseDate, parseReceipt } from "../receipt-parser";
import type { ParsedTotals } from "../types";

function ocrFromLines(texts: string[]): OcrResult {
  return {
    fullText: texts.join("\n"),
    lines: texts.map((text, i) => ({ text, bbox: { x0: 0, y0: i * 40, x1: 500, y1: i * 40 + 30 }, words: [] })),
  };
}

const itemSum = (items: { price: number }[]) => items.reduce((sum, item) => sum + item.price, 0);

describe("parseDate", () => {
  it.each([
    ["2024年5月3日", "2024-05-03"],
    ["2024年05月03日(金) 14:32 責012", "2024-05-03T14:32:00+09:00"],
    ["2024/05/03", "2024-05-03"],
    ["2024/06/12 08:05", "2024-06-12T08:05:00+09:00"],
    ["24-05-03 14:32", "2024-05-03T14:32:00+09:00"],
    ["令和6年5月3日", "2024-05-03"],
    ["令和元年5月3日 9:05", "2019-05-03T09:05:00+09:00"],
    ["12-10-7", undefined],
    ["03-0000-0001", undefined],
    ["2024/13/40", undefined],
    ["2024年2月29日", "2024-02-29"],
    ["2023年2月29日", undefined],
    ["2024年2月31日 14:32", undefined],
    ["2024/04/31", undefined],
    ["24-06-31 14:32", undefined],
    ["令和6年2月30日", undefined],
    ["セブン-イレブン", undefined],
  ])("%s -> %s", (line, expected) => {
    expect(parseDate(line)).toBe(expected);
  });
});

describe("parseDate: spellings printed by Japanese registers", () => {
  it.each([
    // single digits padded with a space, or spaces added by OCR
    ["2024年 5月 3日(金) 14:32", "2024-05-03T14:32:00+09:00"],
    ["2024 年 5 月 3 日 14 : 32", "2024-05-03T14:32:00+09:00"],
    ["2024/ 5/ 3 14:32", "2024-05-03T14:32:00+09:00"],
    ["2024 / 05 / 03", "2024-05-03"],
    ["2024. 5. 3  9:05", "2024-05-03T09:05:00+09:00"],
    ["2024- 5-13", "2024-05-13"],
    ["24/ 5/ 3 14:32", "2024-05-03T14:32:00+09:00"],
    // full-width digits, spaces and punctuation
    ["２０２４年　５月　３日（金）　１４：３２", "2024-05-03T14:32:00+09:00"],
    ["２０２４／０５／０３　１４：３２", "2024-05-03T14:32:00+09:00"],
    // Reiwa years
    ["令和 6年 5月 3日", "2024-05-03"],
    ["令和 元年 5月 3日", "2019-05-03"],
    ["令和６年１２月３１日 23:59", "2024-12-31T23:59:00+09:00"],
    ["㋿6年5月3日", "2024-05-03"],
    ["令和6.5.3", "2024-05-03"],
    ["R6.5.3", "2024-05-03"],
    ["R06/05/03 14:32", "2024-05-03T14:32:00+09:00"],
    ["R 6年 5月 3日", "2024-05-03"],
    // two-digit years
    ["24年5月3日", "2024-05-03"],
    ["'24年 5月 3日 14:32", "2024-05-03T14:32:00+09:00"],
    // times
    ["2024年5月3日 14時32分", "2024-05-03T14:32:00+09:00"],
    ["2024年5月3日 9時 5分", "2024-05-03T09:05:00+09:00"],
    ["2024年5月3日 午後 2時32分", "2024-05-03T14:32:00+09:00"],
    ["2024/05/03 PM12:05", "2024-05-03T12:05:00+09:00"],
    ["2024/05/03 午前 9:05", "2024-05-03T09:05:00+09:00"],
    // days that do not exist stay rejected with spaces
    ["2024年 2月 31日", undefined],
    ["R6.2.30", undefined],
    // not dates, or a year that cannot be told
    ["平成28年5月3日", undefined],
    ["06年5月3日", undefined],
    ["24/ 5/ 3", undefined],
    ["0120-11-12", undefined],
    ["AR6.5.3", undefined],
    ["新宿3 - 1 - 1", undefined],
    ["電池 R6-5-3 ¥500", undefined],
  ])("%s -> %s", (line, expected) => {
    expect(parseDate(normalizeText(line))).toBe(expected);
  });

  it("keeps a padded date line out of the store name and the items", () => {
    const receipt = parseReceipt(
      ocrFromLines(["2024年 5月 3日(金) 14:32", "セブン-イレブン 新宿三丁目店", "おにぎり ¥138", "合計 ¥138"]),
    );
    expect(receipt.purchasedAt).toBe("2024-05-03T14:32:00+09:00");
    expect(receipt.store.name).toBe("セブン-イレブン 新宿三丁目店");
    expect(receipt.items.map((item) => item.name)).toEqual(["おにぎり"]);
  });
});

describe("parseReceipt: subtotal, tax and total that disagree", () => {
  const lines = (subtotal: number, tax: string, total: number) =>
    ocrFromLines(["ファミリーマート", "2024/06/12 08:05", "おにぎり ¥1,000", `小計 ¥${subtotal}`, tax, `合計 ¥${total}`, "クレジット"]);
  const warning = "소계와 소비세를 더한 값이 합계와 다릅니다.";

  it.each([
    ["tax on top", 1000, "外税 10% ¥100", 1100, []],
    ["tax on top, off by one yen", 1000, "外税 10% ¥100", 1101, []],
    ["tax inside", 1000, "(内消費税等 ¥90)", 1000, []],
    ["total misread", 1000, "外税 10% ¥100", 7100, [warning]],
    ["total without the tax on top", 1000, "外税 10% ¥100", 1000, [warning]],
    ["total misread, tax inside", 1000, "(内消費税等 ¥90)", 7000, [warning]],
  ])("%s", (_, subtotal, tax, total, warnings) => {
    const receipt = parseReceipt(lines(subtotal, tax, total));
    expect(receipt.warnings).toEqual(warnings);
    if (warnings.length > 0) expect(receipt.confidence).toBeLessThan(0.9);
    else expect(receipt.confidence).toBe(1);
  });
});

describe("parseReceipt: how the tax is printed", () => {
  // 300 at 8% and 200 at 10%, so 500 + 44 = 544; tax-included prices are 324 and 220.
  const excluded = ["おにぎり ¥300", "ボールペン ¥200"];
  const included = ["おにぎり ¥324", "ボールペン ¥220"];
  const summary = ["(税率 8%対象 ¥324)", "(内消費税等 8% ¥24)", "(税率 10%対象 ¥220)", "(内消費税等 10% ¥20)"];
  const twoSubtotals = ["小計(税抜 8%) ¥300", "消費税等( 8%) ¥24", "小計(税抜10%) ¥200", "消費税等(10%) ¥20"];
  const onTop = { subtotal: 500, tax: 44, taxIncluded: false };
  const inside = { subtotal: 544, tax: 44, taxIncluded: true };

  it.each<[string, string[], string[], Partial<ParsedTotals>]>([
    ["税抜 subtotals per rate", excluded, [...twoSubtotals, "合計 ¥544"], onTop],
    ["税抜 subtotals per rate, 内消費税 summary", excluded, [...twoSubtotals, "合計 ¥544", ...summary], onTop],
    ["小計(税抜), 消費税 per rate", excluded, ["小計(税抜) ¥500", "消費税 8% ¥24", "消費税 10% ¥20", "合計(税込) ¥544"], onTop],
    ["小計(税抜), 内消費税 summary only", excluded, ["小計(税抜) ¥500", "合計(税込) ¥544", ...summary], onTop],
    ["小計(税別), one 消費税等", excluded, ["小計(税別) ¥500", "消費税等 ¥44", "合計 ¥544", "(内消費税等 ¥44)"], onTop],
    ["外税 per rate with 対象", excluded, ["小計 ¥500", "(8%対象 ¥300)", "外税 8% ¥24", "(10%対象 ¥200)", "外税 10% ¥20", "合計 ¥544"], onTop],
    ["外税対象額, 外税額", excluded, ["小計 ¥500", "外税8%対象額 ¥300", "外税額 8% ¥24", "外税10%対象額 ¥200", "外税額 10% ¥20", "合計 ¥544"], onTop],
    ["外税, 内消費税 summary", excluded, ["小計 ¥500", "外税 8% ¥24", "外税 10% ¥20", "合計 ¥544", ...summary], onTop],
    ["外税, empty 内税", excluded, ["小計 ¥500", "外税 8% ¥24", "外税 10% ¥20", "内税 ¥0", "合計 ¥544"], onTop],
    ["対象 and 外税 on one line", excluded, ["小計 ¥500", "(8%対象 ¥300 外税 ¥24)", "(10%対象 ¥200 外税 ¥20)", "合計 ¥544"], onTop],
    ["合計(税抜), 合計(税込)", excluded, ["合計(税抜) ¥500", "消費税 8% ¥24", "消費税 10% ¥20", "合計(税込) ¥544"], onTop],
    ["plain 消費税 that adds up", excluded, ["小計 ¥500", "消費税 ¥44", "合計 ¥544"], onTop],
    ["小計(税込), 内消費税", included, ["小計(税込) ¥544", "合計 ¥544", ...summary], inside],
    ["subtotals with the tax per rate", included, ["小計(税込 8%) ¥324", "小計(税込10%) ¥220", "合計 ¥544", ...summary], inside],
    ["内税 per rate", included, ["小計 ¥544", "内税 8% ¥24", "内税 10% ¥20", "合計 ¥544"], inside],
    ["対象 and 内消費税 on one line", included, ["小計 ¥544", "合計 ¥544", "(8%対象 ¥324 内消費税等 ¥24)", "(10%対象 ¥220 内消費税等 ¥20)"], inside],
    ["内税 with 税抜対象額", included, ["小計 ¥544", "(税抜8%対象額 ¥300)", "内税 8% ¥24", "(税抜10%対象額 ¥200)", "内税 10% ¥20", "合計 ¥544"], inside],
  ])("%s", (_, items, amounts, expected) => {
    const receipt = parseReceipt(ocrFromLines(["ファミリーマート", "2024/06/12 08:05", ...items, ...amounts, "クレジット"]));
    expect(receipt.items.map((item) => item.price)).toEqual(items === excluded ? [300, 200] : [324, 220]);
    expect(receipt.totals).toMatchObject({ ...expected, total: 544 });
    expect(receipt.warnings).toEqual([]);
    expect(receiptTotal({ ...receipt, totals: { ...receipt.totals, total: undefined } })).toBe(544);

    const misread = amounts.map((line) => (/^合計(?!\(税抜)/.test(line) ? line.replace("544", "844") : line));
    const wrong = parseReceipt(ocrFromLines(["ファミリーマート", "2024/06/12 08:05", ...items, ...misread, "クレジット"]));
    expect(wrong.totals.total).toBe(844);
    expect(wrong.warnings).toEqual(["소계와 소비세를 더한 값이 합계와 다릅니다."]);
    // a bare 消費税 only shows on which side it is by adding up
    if (wrong.totals.taxIncluded !== undefined) {
      expect(receiptTotal({ ...wrong, totals: { ...wrong.totals, total: undefined } })).toBe(544);
    }
  });

  it("does not blame the total when the tax itself was not read", () => {
    const read = (total: number) =>
      parseReceipt(ocrFromLines(["ファミリーマート", "2024/06/12 08:05", ...excluded, "小計 ¥500", `合計 ¥${total}`, "クレジット"]));
    expect(read(544).warnings).toEqual([]);
    expect(read(844).warnings).toEqual(["소계와 소비세를 더한 값이 합계와 다릅니다."]);
    expect(read(400).warnings).toEqual(["소계와 소비세를 더한 값이 합계와 다릅니다."]);
  });
});

describe("parseReceipt: a date that does not exist", () => {
  const lines = (date: string) => [date, "セブン-イレブン 新宿三丁目店", "おにぎり ¥138", "合計 ¥138"];
  const receipt = parseReceipt(ocrFromLines(lines("2024年2月31日 14:32")));

  it("is reported as missing and lowers the confidence", () => {
    expect(receipt.purchasedAt).toBeUndefined();
    expect(receipt.warnings).toContain("구매 날짜를 찾지 못했습니다.");
    const valid = parseReceipt(ocrFromLines(lines("2024年2月29日 14:32")));
    expect(valid.purchasedAt).toBe("2024-02-29T14:32:00+09:00");
    expect(receipt.confidence).toBeLessThan(valid.confidence);
  });

  it("is still not taken for the store name or an item", () => {
    expect(receipt.store.name).toBe("セブン-イレブン 新宿三丁目店");
    expect(receipt.items.map((item) => item.name)).toEqual(["おにぎり"]);
  });
});

describe("parseReceipt: seven-eleven (konbini, tax included)", () => {
  const receipt = parseReceipt(sevenEleven);

  it("reads the store header", () => {
    expect(receipt.store).toEqual({
      name: "セブン-イレブン 新宿三丁目店",
      address: "東京都新宿区新宿3-1-1",
      phone: "03-0000-0001",
      invoiceNumber: "T0000000000001",
    });
    expect(receipt.purchasedAt).toBe("2024-05-03T14:32:00+09:00");
  });

  it("reads 4 items with one reduced-rate item", () => {
    expect(receipt.items).toEqual([
      { name: "手巻おにぎりツナマヨ", price: 138, taxRate: 8 },
      { name: "レジ袋 中", price: 5, taxRate: 10 },
      { name: "ビニール傘 65cm", price: 715, taxRate: 10 },
      { name: "単3アルカリ乾電池 4本", price: 437, taxRate: 10 },
    ]);
  });

  it("reads every total", () => {
    expect(receipt.totals).toEqual({
      subtotal: 1295,
      tax: 115,
      taxByRate: { 10: 105, 8: 10 },
      taxIncluded: true,
      total: 1295,
      paid: 2000,
      change: 705,
      paymentMethod: "cash",
    });
  });

  it("is confident", () => {
    expect(receipt.confidence).toBeGreaterThanOrEqual(0.8);
    expect(receipt.warnings).toEqual([]);
    expect(receipt.currency).toBe("JPY");
    expect(receipt.rawLines).toHaveLength(sevenEleven.lines.length);
  });
});

describe("parseReceipt: family-mart (two-line items, tax excluded)", () => {
  const receipt = parseReceipt(familyMart);

  it("reads the store header", () => {
    expect(receipt.store.name).toBe("FamilyMart 渋谷道玄坂店");
    expect(receipt.store.address).toBe("東京都渋谷区道玄坂2-10-7");
    expect(receipt.store.phone).toBe("03-0000-0002");
    expect(receipt.store.invoiceNumber).toBe("T0000000000002");
    expect(receipt.purchasedAt).toBe("2024-06-12T08:05:00+09:00");
  });

  it("merges name lines with the amount on the next line", () => {
    expect(receipt.items).toEqual([
      { name: "おむすび 紅しゃけ", price: 150, taxRate: 8 },
      { name: "ファミチキ", price: 200, taxRate: 8 },
      { name: "お〜いお茶 600ml", price: 140, taxRate: 8 },
      { name: "週刊少年ジャンプ", price: 273, taxRate: 10 },
    ]);
  });

  it("reads every total", () => {
    expect(receipt.totals).toEqual({
      subtotal: 763,
      tax: 66,
      taxByRate: { 8: 39, 10: 27 },
      taxIncluded: false,
      total: 829,
      paymentMethod: "credit",
    });
  });

  it("is confident", () => {
    expect(receipt.confidence).toBeGreaterThanOrEqual(0.8);
    expect(receipt.warnings).toEqual([]);
  });
});

describe("parseReceipt: matsumoto-kiyoshi (drugstore)", () => {
  const receipt = parseReceipt(matsumotoKiyoshi);

  it("reads the store header", () => {
    expect(receipt.store).toEqual({
      name: "マツモトキヨシ 心斎橋南店",
      address: "〒542-0085 大阪府大阪市中央区心斎橋筋2-5-5",
      phone: "06-0000-0003",
      invoiceNumber: "T0000000000003",
    });
    expect(receipt.purchasedAt).toBe("2024-07-20T18:47:00+09:00");
  });

  it("reads 13 products and 1 discount", () => {
    expect(receipt.items).toHaveLength(14);
    expect(receipt.items.filter((item) => item.isDiscount)).toEqual([{ name: "値引", price: -163, isDiscount: true }]);
    expect(receipt.items[0]).toEqual({ name: "アネッサ パーフェクトUVミルク 60ml", price: 3278, taxRate: 10 });
    expect(receipt.items[2]).toMatchObject({ name: "パブロンゴールドA 44錠", price: 1628 });
    expect(receipt.items[3].isDiscount).toBe(true);
    expect(itemSum(receipt.items)).toBe(13394);
  });

  it("attaches the quantity line to the previous item", () => {
    expect(receipt.items[4]).toEqual({
      name: "サロンパスAe 140枚",
      price: 1738,
      quantity: 2,
      unitPrice: 869,
      taxRate: 10,
    });
  });

  it("marks ※ items as reduced rate", () => {
    expect(receipt.items.filter((item) => item.taxRate === 8).map((item) => item.name)).toEqual([
      "イロハス 540ml",
      "キットカット マッチャ 10枚",
    ]);
  });

  it("reads every total", () => {
    expect(receipt.totals).toEqual({
      subtotal: 13394,
      itemCount: 14,
      tax: 1207,
      taxByRate: { 10: 1168, 8: 39 },
      taxIncluded: true,
      total: 13394,
      paid: 15000,
      change: 1606,
      paymentMethod: "cash",
    });
  });

  it("is confident", () => {
    expect(receipt.confidence).toBeGreaterThanOrEqual(0.8);
    expect(receipt.warnings).toEqual([]);
  });
});

describe("parseReceipt: donki (tax-excluded prices, half-width katakana)", () => {
  const receipt = parseReceipt(donki);

  it("reads the store header", () => {
    expect(receipt.store).toEqual({
      name: "ドン・キホーテ 道頓堀御堂筋店",
      address: "〒542-0071 大阪府大阪市中央区道頓堀1-6-12",
      phone: "0570-000-004",
      invoiceNumber: "T0000000000004",
    });
    expect(receipt.purchasedAt).toBe("2024-09-21T22:41:00+09:00");
  });

  it("reads 7 items with normalized names", () => {
    expect(receipt.items).toHaveLength(7);
    expect(receipt.items.map((item) => item.name)).toEqual([
      "ジョウネツカカク ウルトラファインバブル シャワーヘッド",
      "キットカット ミニ オトナノアマサ コイマッチャ 12マイ",
      "ブラックサンダー ミニバー ファミリーパック",
      "サンテフィエックス ブイプラス ゲンヤク メグスリ 12ml",
      "メラノCC ヤクヨウ シミシュウチュウタイサク ビヨウエキ 20ml",
      "イチラン ラーメン ハカタホソメン 5ショクイリ",
      "レジブクロ トクダイ",
    ]);
    expect(receipt.items.map((item) => item.price)).toEqual([1980, 498, 894, 1280, 1090, 1880, 10]);
    expect(receipt.items.map((item) => item.taxRate)).toEqual([10, 8, 8, 10, 10, 8, 10]);
  });

  it("builds a two-line item from its quantity line", () => {
    expect(receipt.items[2]).toEqual({
      name: "ブラックサンダー ミニバー ファミリーパック",
      price: 894,
      quantity: 3,
      unitPrice: 298,
      taxRate: 8,
    });
  });

  it("reads every total", () => {
    expect(receipt.totals).toEqual({
      subtotal: 7632,
      tax: 697,
      taxByRate: { 8: 261, 10: 436 },
      taxIncluded: false,
      total: 8329,
      paid: 10000,
      change: 1671,
      paymentMethod: "cash",
    });
  });

  it("is confident", () => {
    expect(receipt.confidence).toBeGreaterThanOrEqual(0.8);
    expect(receipt.warnings).toEqual([]);
  });
});

describe("parseReceipt: restaurant-izakaya (messy, no subtotal)", () => {
  const receipt = parseReceipt(izakaya);

  it("reads the store header without TEL or postal marks", () => {
    expect(receipt.store).toEqual({
      name: "居酒屋 とり吉",
      address: "京都市中京区木屋町通四条上ル",
      phone: "075-000-0005",
    });
    expect(receipt.purchasedAt).toBe("2024-08-15T20:14:00+09:00");
  });

  it("parses the readable items with inline quantities", () => {
    expect(receipt.items).toEqual([
      { name: "生ビール", price: 1200, quantity: 2, unitPrice: 600 },
      { name: "ハイボール", price: 550 },
      { name: "焼き鳥盛合せ", price: 1480 },
      { name: "枝豆", price: 760, quantity: 2, unitPrice: 380 },
      { name: "唐揚げ", price: 720 },
      { name: "お通し", price: 800, quantity: 2, unitPrice: 400 },
    ]);
  });

  it("does not turn the table number into an item", () => {
    expect(receipt.items.some((item) => item.name.includes("テーブル"))).toBe(false);
  });

  it("reads the total", () => {
    expect(receipt.totals).toEqual({ total: 6190, taxIncluded: true });
  });

  it("degrades gracefully with warnings", () => {
    expect(receipt.confidence).toBeLessThan(0.8);
    expect(receipt.confidence).toBeGreaterThan(0);
    expect(receipt.warnings.length).toBeGreaterThan(0);
    expect(receipt.warnings.some((w) => w.includes("だし巻き玉子"))).toBe(true);
    expect(receipt.warnings.some((w) => w.includes("5510"))).toBe(true);
  });
});

describe("parseReceipt: edge cases", () => {
  it("never throws on empty or malformed input", () => {
    expect(() => parseReceipt({ fullText: "", lines: [] })).not.toThrow();
    expect(() => parseReceipt({} as OcrResult)).not.toThrow();
    expect(() => parseReceipt({ fullText: "", lines: [{}] } as unknown as OcrResult)).not.toThrow();

    const receipt = parseReceipt({ fullText: "", lines: [] });
    expect(receipt.items).toEqual([]);
    expect(receipt.store.name).toBe("");
    expect(receipt.confidence).toBe(0);
    expect(receipt.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("survives pure noise", () => {
    const receipt = parseReceipt(ocrFromLines(["###", "1234567890123456", "---", "%%% 8% %%%"]));
    expect(receipt.items).toEqual([]);
    expect(receipt.confidence).toBeLessThan(0.5);
  });

  it("skips greetings when picking the store name", () => {
    const receipt = parseReceipt(
      ocrFromLines(["いらっしゃいませ", "ご来店ありがとうございます", "ローソン 京都駅前店", "コーヒー 150", "合計 150"]),
    );
    expect(receipt.store.name).toBe("ローソン 京都駅前店");
    expect(receipt.items).toEqual([{ name: "コーヒー", price: 150 }]);
  });

  it("flags a paid/change mismatch", () => {
    const receipt = parseReceipt(
      ocrFromLines(["テスト商店", "2024/01/02", "パン 200", "合計 200", "お預り 1,000", "お釣り 700"]),
    );
    expect(receipt.totals).toMatchObject({ total: 200, paid: 1000, change: 700 });
    expect(receipt.warnings).toHaveLength(1);
    expect(receipt.confidence).toBeLessThan(0.9);
  });

  it("treats a discount after the subtotal as a receipt-level discount", () => {
    const receipt = parseReceipt(
      ocrFromLines(["テスト商店", "2024/01/02", "弁当 500", "お茶 150", "小計 650", "クーポン値引 -50", "合計 600", "現金 600"]),
    );
    expect(receipt.items).toHaveLength(2);
    expect(receipt.totals).toMatchObject({ subtotal: 650, discount: -50, total: 600, paid: 600, paymentMethod: "cash" });
    expect(receipt.warnings).toEqual([]);
  });

  it("makes printed-positive discounts negative", () => {
    const receipt = parseReceipt(ocrFromLines(["テスト商店", "弁当 500", "割引 50", "合計 450"]));
    expect(receipt.items[1]).toEqual({ name: "割引", price: -50, isDiscount: true });
  });

  it("keeps a product whose name contains 町 after the first item", () => {
    const receipt = parseReceipt(ocrFromLines(["酒屋", "ビール 300", "下町のナポレオン 720ml 1,480", "合計 1,780"]));
    expect(receipt.items.map((item) => item.name)).toEqual(["ビール", "下町のナポレオン 720ml"]);
  });

  it("does not assign tax rates when the receipt has no reduced-rate marking", () => {
    const receipt = parseReceipt(ocrFromLines(["テスト商店", "ペン 110", "合計 110"]));
    expect(receipt.items[0].taxRate).toBeUndefined();
  });
});
