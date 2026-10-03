import { describe, expect, it } from "vitest";
import familyMart from "../../ocr/fixtures/family-mart.json";
import matsumotoKiyoshi from "../../ocr/fixtures/matsumoto-kiyoshi.json";
import { parseReceipt } from "../../parser/receipt-parser";
import { computeShares, receiptTotal } from "../receipt-split";

const sum = (shares: Record<string, number>) => Object.values(shares).reduce((a, b) => a + b, 0);

describe("receiptTotal", () => {
  it("uses the printed total", () => {
    expect(receiptTotal(parseReceipt(familyMart))).toBe(829);
  });

  it("falls back to the item sum", () => {
    const parsed = parseReceipt(familyMart);
    expect(receiptTotal({ ...parsed, totals: {} })).toBe(763);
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
