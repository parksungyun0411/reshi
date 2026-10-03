import { describe, expect, it } from "vitest";
import {
  classifyLine,
  detectPaymentMethod,
  GREETING_RE,
  INVOICE_NUMBER_RE,
  isAddressLine,
  META_RE,
  PHONE_RE,
} from "../keywords";

describe("classifyLine", () => {
  it.each([
    ["小計 ¥763", "subtotal"],
    ["小 計 ￥1,295", "subtotal"],
    ["小計(税抜) ¥7,632", "subtotal"],
    ["合計 ¥829", "total"],
    ["合 計 ￥1,295", "total"],
    ["税込合計 1,080", "total"],
    ["お買上計 2,000", "total"],
    ["お買上点数 14点", "itemCount"],
    ["点数 3点", "itemCount"],
    ["(内消費税等 ￥105)", "taxIncluded"],
    ["内税 8% 10", "taxIncluded"],
    ["外税 8% ¥39", "taxExcluded"],
    ["消費税 10% ¥436", "tax"],
    ["(8%対象 ¥490)", "taxableBase"],
    ["10%対象 ¥273", "taxableBase"],
    ["(税抜8%対象額 ¥3,272)", "taxableBase"],
    ["お預り ￥2,000", "paid"],
    ["お預かり 5,000", "paid"],
    ["お釣り ￥705", "change"],
    ["おつり 705", "change"],
    ["釣銭 705", "change"],
    ["値引 -163", "discount"],
    ["割引 10% -50", "discount"],
    ["領収書", "receiptTitle"],
    ["領 収 証", "receiptTitle"],
    ["レシート", "receiptTitle"],
    ["TEL 03-9876-5432", "phone"],
    ["電話:03-1234-5678", "phone"],
    ["〒542-0085", "postal"],
    ["登録番号 T9876543210987", "invoice"],
    ["手巻おにぎりツナマヨ ※138", null],
    ["HOTEL アメニティ 300", null],
    ["ﾚｼﾞﾌﾞｸﾛ M ¥5", null],
  ])("%s -> %s", (line, expected) => {
    expect(classifyLine(line)).toBe(expected);
  });
});

describe("detectPaymentMethod", () => {
  it.each([
    ["現金 ¥1,000", "cash"],
    ["クレジット ¥829", "credit"],
    ["ｸﾚｼﾞｯﾄ 829", "credit"],
    ["電子マネー 500", "emoney"],
    ["交通系IC 500", "emoney"],
    ["iD 支払 500", "emoney"],
    ["PayPay 支払 500", "qr"],
    ["合計 500", null],
  ])("%s -> %s", (line, expected) => {
    expect(detectPaymentMethod(line)).toBe(expected);
  });
});

describe("patterns", () => {
  it("extracts invoice registration numbers", () => {
    expect(INVOICE_NUMBER_RE.exec("登録番号T1234567890123")?.[0]).toBe("T1234567890123");
    expect(INVOICE_NUMBER_RE.test("T12345")).toBe(false);
  });

  it("extracts phone numbers with or without a label", () => {
    expect(PHONE_RE.exec("TEL:06-1111-2222")?.[1]).toBe("06-1111-2222");
    expect(PHONE_RE.exec("電話 03(1234)5678")?.[1]).toBe("03(1234)5678");
    expect(PHONE_RE.exec("075-222-3333")?.[2]).toBe("075-222-3333");
    expect(PHONE_RE.test("24-09-21 22:41")).toBe(false);
  });

  it("recognizes greetings", () => {
    expect(GREETING_RE.test("いらっしゃいませ")).toBe(true);
    expect(GREETING_RE.test("ご来店ありがとうございます")).toBe(true);
    expect(GREETING_RE.test("セブン-イレブン")).toBe(false);
  });

  it("recognizes register/table lines but not plastic bags", () => {
    expect(META_RE.test("レジ#2")).toBe(true);
    expect(META_RE.test("レジ0003担当:0123")).toBe(true);
    expect(META_RE.test("テーブル12")).toBe(true);
    expect(META_RE.test("2名様")).toBe(true);
    expect(META_RE.test("レジ袋中5")).toBe(false);
    expect(META_RE.test("レジブクロM")).toBe(false);
  });

  it("recognizes address lines", () => {
    expect(isAddressLine("〒542-0085")).toBe(true);
    expect(isAddressLine("東京都新宿区新宿3-1-1")).toBe(true);
    expect(isAddressLine("京都市中京区木屋町通四条上ル")).toBe(true);
    expect(isAddressLine("新宿三丁目店")).toBe(false);
    expect(isAddressLine("町田駅前店")).toBe(false);
    expect(isAddressLine("居酒屋 とり吉")).toBe(false);
  });
});
