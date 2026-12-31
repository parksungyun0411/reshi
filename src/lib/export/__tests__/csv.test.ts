import { describe, expect, it } from "vitest";
import type { ReceiptRecord, Trip } from "../../db/db";
import { blankReceipt } from "../../edit/receipt-edit";
import { itemsCsv, receiptsCsv, toCsv } from "../csv";

const trip: Trip = {
  id: "t",
  name: "오사카",
  members: [
    { id: "a", name: "민지" },
    { id: "b", name: "준호" },
  ],
  krwPer100Jpy: 900,
  createdAt: 0,
};

const dinner: ReceiptRecord = {
  id: "r1",
  tripId: "t",
  imageDataUrl: "",
  parsed: {
    ...blankReceipt(),
    store: { name: "居酒屋 とり吉" },
    purchasedAt: "2026-05-03T20:14:00+09:00",
    items: [
      { name: "生ビール", price: 1200, quantity: 2, unitPrice: 600, taxRate: 10 },
      { name: "値引", price: -200, isDiscount: true },
    ],
    totals: { total: 1001, paymentMethod: "credit" },
  },
  translated: { "居酒屋 とり吉": "이자카야 토리요시", 生ビール: "생맥주" },
  split: { mode: "equal", paidBy: "b", assignments: {}, shares: { a: 501, b: 500 } },
  createdAt: 2,
};

const lunch: ReceiptRecord = {
  ...dinner,
  id: "r2",
  parsed: { ...blankReceipt(), store: { name: "식당" }, purchasedAt: "2026-05-02", totals: { total: 800 } },
  translated: {},
  split: undefined,
  category: "food",
  createdAt: 3,
};

const lines = (csv: string) => csv.replace("\uFEFF", "").trimEnd().split("\r\n");

describe("toCsv", () => {
  it("starts with a BOM and quotes commas, quotes and line breaks", () => {
    expect(toCsv([["a,b", 'say "hi"', "x\ny", 3, undefined]])).toBe('\uFEFF"a,b","say ""hi""","x\ny",3,\r\n');
  });

  it("neutralizes text that a spreadsheet would run as a formula, but not negative numbers", () => {
    expect(lines(toCsv([["=1+1", "@cmd", "+82", -200]]))).toEqual(["'=1+1,'@cmd,'+82,-200"]);
  });
});

describe("receiptsCsv", () => {
  it("writes one row per receipt in purchase order with shares and won amounts", () => {
    expect(lines(receiptsCsv(trip, [dinner, lunch]))).toEqual([
      "구매 일시,가게,가게(원문),카테고리,합계(엔),합계(원),결제 수단,결제한 사람,민지 부담(엔),준호 부담(엔),비고",
      "2026.05.02,식당,식당,식비,800,7200,,,400,400,",
      "2026.05.03 20:14,이자카야 토리요시,居酒屋 とり吉,식비,1001,9009,신용카드,준호,501,500,",
    ]);
  });

  it("leaves the won column empty without a rate", () => {
    const row = lines(receiptsCsv({ ...trip, krwPer100Jpy: undefined }, [lunch]))[1];
    expect(row).toBe("2026.05.02,식당,식당,식비,800,,,,400,400,");
  });

  it("marks a total that was not read from the receipt", () => {
    const unread = { ...dinner, parsed: { ...dinner.parsed, totals: {} } };
    expect(lines(receiptsCsv(trip, [unread, lunch])).map((row) => row.split(",").at(-1))).toEqual([
      "비고",
      "",
      "합계 미확인(품목으로 계산)",
    ]);
  });
});

describe("itemsCsv", () => {
  it("writes one row per item", () => {
    expect(lines(itemsCsv([dinner, lunch]))).toEqual([
      "구매 일시,가게,품목,품목(원문),수량,금액(엔),세율(%)",
      "2026.05.03 20:14,이자카야 토리요시,생맥주,生ビール,2,1200,10",
      "2026.05.03 20:14,이자카야 토리요시,値引,値引,,-200,",
    ]);
  });
});
