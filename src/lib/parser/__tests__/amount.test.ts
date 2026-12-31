import { describe, expect, it } from "vitest";
import {
  extractLooseTrailingAmount,
  extractTrailingAmount,
  parseAmount,
  parseQuantity,
  stripQuantityTokens,
} from "../amount";

describe("parseAmount", () => {
  it.each([
    ["¥1,234", 1234],
    ["￥１，２３４", 1234],
    ["1,234円", 1234],
    ["1234", 1234],
    ["0", 0],
    ["-120", -120],
    ["▲120", -120],
    ["△120", -120],
    ["¥-120", -120],
    ["-¥120", -120],
    ["120-", -120],
    ["(¥105)", 105],
    ["12,345,6", null],
    ["8%", null],
    ["2点", null],
    ["12ml", null],
    ["14:32", null],
    ["03-0000-0001", null],
    ["4901234567894", null],
    ["68O", null],
    ["", null],
  ])("%s -> %s", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });
});

describe("extractTrailingAmount", () => {
  it("splits name and amount", () => {
    expect(extractTrailingAmount("ビニール傘 65cm 715")).toEqual({ amount: 715, rest: "ビニール傘 65cm", marker: "" });
  });

  it("handles an amount-only line", () => {
    expect(extractTrailingAmount("¥150")).toEqual({ amount: 150, rest: "", marker: "" });
  });

  it("reports a reduced-tax marker glued to the amount", () => {
    expect(extractTrailingAmount("手巻おにぎり ※138")).toMatchObject({ amount: 138, marker: "※", rest: "手巻おにぎり" });
    expect(extractTrailingAmount("お茶 ¥150軽")).toMatchObject({ amount: 150, marker: "軽" });
    expect(extractTrailingAmount("パン 120*")).toMatchObject({ amount: 120, marker: "*" });
  });

  it("accepts a yen amount glued to the label", () => {
    expect(extractTrailingAmount("合計¥829")).toMatchObject({ amount: 829, rest: "合計" });
  });

  it("looks through closing parentheses", () => {
    expect(extractTrailingAmount("(8%対象 ¥138)")).toMatchObject({ amount: 138, rest: "(8%対象" });
  });

  it("reads negative amounts", () => {
    expect(extractTrailingAmount("値引 -163")).toMatchObject({ amount: -163, rest: "値引" });
    expect(extractTrailingAmount("割引 ▲50")).toMatchObject({ amount: -50 });
  });

  it.each(["東京都新宿区新宿3-1-1", "TEL 03-0000-0002", "2024/06/12 08:05", "お買上点数 14点", "外税 8%", "生ビール ×2", "だし巻き玉子 68O", "JAN 4901234567894"])(
    "returns null for %s",
    (line) => {
      expect(extractTrailingAmount(line)).toBeNull();
    },
  );
});

describe("extractLooseTrailingAmount", () => {
  it("finds a number glued to a label", () => {
    expect(extractLooseTrailingAmount("合計829")).toBe(829);
    expect(extractLooseTrailingAmount("お釣り1,671円")).toBe(1671);
  });

  it("returns null when the line does not end in a number", () => {
    expect(extractLooseTrailingAmount("消費税等(8%)")).toBeNull();
  });
});

describe("parseQuantity", () => {
  it.each([
    ["2点", { quantity: 2 }],
    ["×2", { quantity: 2 }],
    ["2コ", { quantity: 2 }],
    ["2ｺ", { quantity: 2 }],
    ["3個", { quantity: 3 }],
    ["@198", { unitPrice: 198 }],
    ["2点 ×198", { quantity: 2, unitPrice: 198 }],
    ["(2点 ×869)", { quantity: 2, unitPrice: 869 }],
    ["3コ X 単298", { quantity: 3, unitPrice: 298 }],
    ["@1,980 ×2", { quantity: 2, unitPrice: 1980 }],
    ["2個 単価198", { quantity: 2, unitPrice: 198 }],
    ["生ビール ×2", { quantity: 2 }],
    ["2 × ¥198", { quantity: 2, unitPrice: 198 }],
    ["2×198", { quantity: 2, unitPrice: 198 }],
    ["(2 × @198)", { quantity: 2, unitPrice: 198 }],
    ["2 X 1,980円", { quantity: 2, unitPrice: 1980 }],
    ["3 × ¥5", { quantity: 3, unitPrice: 5 }],
    ["198 × 2", { quantity: 2 }],
    ["¥198×2", { quantity: 2 }],
    ["@198×2点", { quantity: 2, unitPrice: 198 }],
    ["198円 × 2点", { quantity: 2 }],
    ["単価198 × 2", { quantity: 2, unitPrice: 198 }],
  ])("%s", (input, expected) => {
    expect(parseQuantity(input)).toEqual(expected);
  });

  it.each(["サロンパスAe 140枚", "キットカット 12マイ", "単3アルカリ乾電池 4本", "ビオレ UV アクアリッチ", ""])(
    "returns null for %s",
    (input) => {
      expect(parseQuantity(input)).toBeNull();
    },
  );
});

describe("stripQuantityTokens", () => {
  it("leaves nothing for a pure quantity line", () => {
    expect(stripQuantityTokens("(2点 ×869)")).toBe("");
    expect(stripQuantityTokens("3コ X 単298")).toBe("");
  });

  it("keeps the item name", () => {
    expect(stripQuantityTokens("生ビール ×2")).toBe("生ビール");
  });
});
