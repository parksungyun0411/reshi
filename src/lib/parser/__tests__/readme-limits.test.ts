import { describe, expect, it } from "vitest";
import { applyDraft, blankReceipt, toDraft } from "../../edit/receipt-edit";
import izakaya from "../../ocr/fixtures/restaurant-izakaya.json";
import { computeShares } from "../../split/receipt-split";
import { parseReceipt } from "../receipt-parser";
import type { ParsedReceipt } from "../types";

// What README.md says about warnings, and the notations it lists as not read.
// When a row changes here, change the sentence there too.

const readAll = (...texts: string[]) =>
  parseReceipt({
    fullText: texts.join("\n"),
    lines: texts.map((text, i) => ({ text, bbox: { x0: 0, y0: i * 40, x1: 500, y1: i * 40 + 30 }, words: [] })),
  });
const read = (...lines: string[]) => readAll("ローソン", "2024/06/12", ...lines);

/** The total the edit screen fills in for an emptied one, or "ask". */
function filled(parsed: ParsedReceipt): number | string | undefined {
  const receipt = { parsed, translated: {} };
  const draft = toDraft(receipt);
  draft.amounts.total = "";
  const result = applyDraft(receipt, draft, []);
  return result.ok ? result.changes.parsed.totals.total : "ask";
}

const SUMS = "소계와 소비세를 더한 값이 합계와 다릅니다.";
const PAID = "받은 금액에서 거스름돈을 뺀 값이 합계와 다릅니다.";
const NO_TOTAL = ["소계/합계를 찾지 못해 품목 합계를 검증하지 못했습니다.", "합계 금액을 찾지 못했습니다."];
const items = (sum: number, printed: number) => `품목 합계(${sum}엔)가 영수증의 소계/합계(${printed}엔)와 맞지 않습니다.`;
const taxRange = (tax: number) => `소비세(${tax}엔)가 품목 금액의 8~10%와 맞지 않습니다.`;

describe("README: what is checked", () => {
  it.each<[string, string[], string[]]>([
    ["everything agrees", ["お茶 ¥1000", "小計 ¥1000", "外税 ¥100", "合計 ¥1100", "お預り ¥1100"], []],
    ["items 1 yen off the 小計", ["お茶 ¥1000", "小計 ¥1001", "外税 ¥100", "合計 ¥1101"], []],
    ["items 2 yen off the 小計", ["お茶 ¥1000", "小計 ¥1002", "外税 ¥100", "合計 ¥1102"], [items(1000, 1002)]],
    ["items off the 合計", ["お茶 ¥1000", "合計 ¥1300"], [items(1000, 1300)]],
    ["小計 and tax off the 合計", ["お茶 ¥1000", "小計 ¥1000", "外税 ¥100", "合計 ¥1300"], [SUMS]],
    ["tax inside the prices is not 8 to 10%", ["お茶 ¥1000", "合計 ¥1000", "(内消費税 ¥40)"], [taxRange(40)]],
    ["payment off the 合計", ["お茶 ¥1000", "合計 ¥1000", "お預り ¥2000", "お釣り ¥100"], [PAID]],
  ])("%s", (_, lines, warnings) => {
    expect(read(...lines).warnings).toEqual(warnings);
  });

  it("warns when the store name or the date is missing", () => {
    expect(readAll("お茶 ¥1000", "合計 ¥1000").warnings).toEqual([
      "가게 이름을 찾지 못했습니다.",
      "구매 날짜를 찾지 못했습니다.",
    ]);
  });

  it("reads 6 items and gives 2 warnings for the izakaya sample in the screenshot", () => {
    const { items, warnings } = parseReceipt(izakaya);
    expect([items.length, warnings.length]).toEqual([6, 2]);
  });
});

describe("README: a difference taken for the tax", () => {
  it.each<[string, string[], number[], number[]]>([
    ["without 小計: 8 to 10%", ["お茶 ¥1000"], [1080, 1090, 1100], [1050, 1070, 1110]],
    ["with 小計: up to 10%", ["お茶 ¥1000", "小計 ¥1000"], [1010, 1050, 1080, 1100], [1110, 1150]],
  ])("%s", (_, lines, silent, warned) => {
    for (const total of silent) expect(read(...lines, `合計 ¥${total}`).warnings).toEqual([]);
    for (const total of warned) expect(read(...lines, `合計 ¥${total}`).warnings).toHaveLength(1);
  });
});

describe("README: notations that are not read", () => {
  it.each(["サービス料", "宿泊税", "入湯税"])("%s: silent when it can pass for the tax, a warning otherwise", (name) => {
    let silent = 0;
    let warned = 0;
    for (const sum of [980, 1000, 3000, 4280, 10000]) {
      for (const percent of [2, 5, 8, 10, 12, 15]) {
        const charge = Math.floor((sum * percent) / 100);
        const total = sum + charge;
        const cases: [string[], number, boolean][] = [
          [[], total, charge <= sum * 0.1 + 1],
          ...[8, 10].map((rate): [string[], number, boolean] => {
            const tax = Math.floor((total * rate) / (100 + rate));
            return [[`(内消費税等 ¥${tax})`], total, Math.abs(tax - charge) <= 1];
          }),
          [[`消費税 ¥${Math.floor(total / 10)}`], total + Math.floor(total / 10), false],
        ];
        for (const [taxLines, printed, passes] of cases) {
          const receipt = read(`料理 ¥${sum}`, `小計 ¥${sum}`, `${name} ¥${charge}`, `合計 ¥${printed}`, ...taxLines);
          expect(receipt.totals.total).toBe(printed);
          expect({ sum, charge, taxLines, warnings: receipt.warnings }).toEqual({
            sum,
            charge,
            taxLines,
            warnings: passes ? [] : [SUMS],
          });
          if (passes) silent += 1;
          else warned += 1;
        }
      }
    }
    expect(Math.min(silent, warned)).toBeGreaterThan(20);
  });

  it.each<[string[], string[]]>([
    [["現金 ¥900"], [PAID]],
    [["お預り ¥1000", "お釣り ¥100"], [PAID]],
    [["クレジット ¥900"], []],
    [["Suica支払 ¥900"], []],
    [["PayPay ¥900"], []],
    [["お支払額 ¥900"], []],
  ])("ポイント利用 after 合計, then %j", (payment, warnings) => {
    const receipt = read("お茶 ¥1000", "合計 ¥1000", "(内消費税 ¥74)", "ポイント利用 -100", ...payment);
    expect(receipt).toMatchObject({ totals: { total: 1000 }, warnings });
  });

  it.each<[string, string[], number, string[], number | string]>([
    ["免税 with 外税", ["お茶 ¥1000", "小計 ¥1000", "外税 ¥100", "免税 -100", "合計 ¥1000"], 1000, [SUMS], "ask"],
    ["切手, most of it", ["切手 ¥840", "お茶 ¥108", "合計 ¥948", "(内消費税等 ¥8)"], 948, [taxRange(8)], 948],
    ["切手, a little of it", ["切手 ¥84", "お茶 ¥1100", "合計 ¥1184", "(内消費税等 ¥100)"], 1184, [], 1184],
    ["外税 and 内税 items", ["お茶 ¥300", "ペン ¥220", "小計 ¥520", "外税 8% ¥24", "内税 10% ¥20", "合計 ¥544"], 544, [], "ask"],
    ["外税 and 内税 items, no 小計", ["お茶 ¥300", "ペン ¥220", "外税 8% ¥24", "内税 10% ¥20", "合計 ¥544"], 544, [], "ask"],
    ["ポイント値引 after 合計", ["お茶 ¥1000", "合計 ¥1000", "ポイント値引 -100", "クレジット ¥900"], 1000, [items(900, 1000)], "ask"],
    ["a dash that ends the amount", ["お茶 ¥300-", "弁当 ¥700-", "合計 ¥1,000-"], -1000, [], -1000],
    ["a coupon for the next visit", ["お茶 ¥1000", "合計 ¥1000", "次回使えるクーポン ¥100"], 1000, [items(900, 1000)], "ask"],
  ])("%s", (_, lines, total, warnings, fill) => {
    const receipt = read(...lines);
    expect(receipt).toMatchObject({ totals: { total }, warnings });
    expect(filled(receipt)).toBe(fill);
  });

  it.each(["担当者セット", "店員さん人形", "お客様感謝セット", "対象年齢3歳パズル", "知育玩具(対象3歳)", "数量限定弁当", "個数限定弁当", "荷物預り", "小計シール", "お会計ノート", "点数シール", "お釣り銭ケース"])(
    "%s is left out of the items",
    (name) => {
      const receipt = read(`${name} ¥500`, "お茶 ¥100", "合計 ¥600");
      expect(receipt.items.map((item) => item.name)).toEqual(["お茶"]);
      expect(receipt.warnings).toEqual([items(100, 600)]);
      // as small as a tax
      expect(read(`${name} ¥50`, "お茶 ¥600", "合計 ¥650").warnings).toEqual([]);
    },
  );

  it("leaves out a discount whose amount is on the next line", () => {
    const receipt = read("お茶 ¥1000", "割引 20%", "-200", "合計 ¥800");
    expect(receipt.items).toHaveLength(1);
    expect(receipt.warnings).toEqual([items(1000, 800)]);
  });

  it.each(["20%引 -200", "30%OFF -300", "半額 -500"])("does not mark %s as a discount", (line) => {
    const amount = Number(line.split(" ")[1]);
    const receipt = read("お茶 ¥1000", line, `合計 ¥${1000 + amount}`);
    expect(receipt.items[1]).toMatchObject({ price: amount });
    expect(receipt.items[1].isDiscount).toBeFalsy();
    // everybody gets a part of it, not only the one who had the tea
    expect(computeShares(receipt, "items", { 0: ["a"] }, ["a", "b"])).toEqual({ a: 1000 + amount / 2, b: amount / 2 });
    expect(receipt.warnings).toEqual([]);
  });

  it.each([
    ["お茶 ¥1000", "ガム ¥90", "クレジット ¥1090"],
    ["Tea ¥1000", "Subtotal ¥1000", "Tax ¥100", "Total ¥1100"],
  ])("takes the last line for an item when there is no 小計, 消費税 or 合計: %s", (...lines) => {
    const receipt = read(...lines);
    expect(receipt.items).toHaveLength(lines.length);
    expect(receipt.warnings).toEqual(NO_TOTAL);
  });

  it.each<[string, string, number | undefined]>([
    ["お茶 2点", "お茶", 2],
    ["お茶 ×2", "お茶", 2],
    ["お茶 2点 ×198", "お茶 2点 ×198", undefined],
    ["お茶 2 × ¥198", "お茶 2 × ¥198", undefined],
    ["お茶 @198 × 2", "お茶 @198", 2],
    ["お茶 198 × 2", "お茶 198", 2],
  ])("reads the quantity on the line of the name, %s", (line, name, quantity) => {
    const receipt = read(`${line} ¥396`, "合計 ¥396");
    expect(receipt.items.map((item) => [item.name, item.price, item.quantity])).toEqual([[name, 396, quantity]]);
    expect(receipt.warnings).toEqual([]);
  });

  it("does not read an item whose price is followed by the one with the tax", () => {
    const receipt = read("コーヒー 400円(税込440円)", "合計 ¥440");
    expect(receipt).toMatchObject({ items: [], totals: { total: 440 }, warnings: ["품목을 한 줄도 읽지 못했습니다."] });
  });

  it("takes a pack of 10 for 10 of them", () => {
    const receipt = read("卵 10個 ¥250", "合計 ¥250");
    expect(receipt.items).toMatchObject([{ name: "卵", price: 250, quantity: 10 }]);
    expect(receipt.warnings).toEqual([]);
  });

  it("warns about 現金 above お預り although the payment adds up", () => {
    const receipt = read("お茶 ¥1000", "合計 ¥1000", "現金 ¥1000", "お預り ¥2000", "お釣り ¥1000");
    expect(receipt).toMatchObject({ totals: { total: 1000, paid: 1000 }, warnings: [PAID] });
  });

  it("takes a quantity without a unit for a part of the name", () => {
    const receipt = read("生ビール 2 1,200", "合計 ¥1200");
    expect(receipt.items).toEqual([{ name: "生ビール 2", price: 1200 }]);
    expect(receipt.warnings).toEqual([]);
  });

  it.each([
    ["198 × 2", undefined],
    ["@198 × 2", 198],
    ["2点 ×198", 198],
  ])("reads the quantity from a line of its own, %s", (line, unitPrice) => {
    const [item] = read("お茶", `${line} ¥396`, "合計 ¥396").items;
    expect([item.name, item.price, item.quantity, item.unitPrice]).toEqual(["お茶", 396, 2, unitPrice]);
  });

  it("says that no items were read when only the total was typed in by hand", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = toDraft(receipt);
    Object.assign(draft, { storeName: "ローソン", date: "2024-06-12" });
    draft.amounts.total = "500";
    const result = applyDraft(receipt, draft, []);
    expect(result.ok && result.changes.parsed.warnings).toEqual(["품목을 한 줄도 읽지 못했습니다."]);
  });
});
