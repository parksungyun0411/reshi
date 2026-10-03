import { describe, expect, it } from "vitest";
import { compactText, normalizeText } from "../normalize";

describe("normalizeText", () => {
  it("converts half-width katakana to full-width, composing voiced marks", () => {
    expect(normalizeText("ｻﾝﾄﾞｲｯﾁ")).toBe("サンドイッチ");
    expect(normalizeText("ﾊﾟﾌﾞﾛﾝｺﾞｰﾙﾄﾞ")).toBe("パブロンゴールド");
  });

  it("converts full-width digits, latin and yen sign to ASCII", () => {
    expect(normalizeText("￥１，２３４")).toBe("¥1,234");
    expect(normalizeText("ＴＥＬ：０３－１２３４")).toBe("TEL:03-1234");
  });

  it("treats a backslash before digits as a yen sign", () => {
    expect(normalizeText("合計 \\1,234")).toBe("合計 ¥1,234");
  });

  it("joins a yen sign separated from its number", () => {
    expect(normalizeText("¥ 500")).toBe("¥500");
  });

  it("turns minus look-alikes and triangles before an amount into '-'", () => {
    expect(normalizeText("値引 ▲120")).toBe("値引 -120");
    expect(normalizeText("値引 △ 120")).toBe("値引 -120");
    expect(normalizeText("割引 −¥50")).toBe("割引 -¥50");
  });

  it("keeps the katakana long-vowel mark intact", () => {
    expect(normalizeText("コーラ ー120")).toBe("コーラ ー120");
  });

  it("strips spaces around thousands separators", () => {
    expect(normalizeText("1 , 234円")).toBe("1,234円");
    expect(normalizeText("12 ,345")).toBe("12,345");
    expect(normalizeText("A, 12")).toBe("A, 12");
  });

  it("collapses whitespace including full-width spaces", () => {
    expect(normalizeText("  合　計　　￥829 ")).toBe("合 計 ¥829");
  });
});

describe("compactText", () => {
  it("removes every space", () => {
    expect(compactText("合　計 ￥829")).toBe("合計¥829");
    expect(compactText("領 収 証")).toBe("領収証");
  });
});
