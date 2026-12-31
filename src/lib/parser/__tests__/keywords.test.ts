import { describe, expect, it } from "vitest";
import {
  classifyLine,
  detectPaymentMethod,
  GREETING_RE,
  INVOICE_NUMBER_RE,
  isAddressLine,
  META_RE,
  PHONE_RE,
  startsLongerWord,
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
    ["TEL 03-0000-0002", "phone"],
    ["電話:03-0000-0001", "phone"],
    ["〒542-0085", "postal"],
    ["登録番号 T0000000000002", "invoice"],
    ["手巻おにぎりツナマヨ ※138", null],
    ["HOTEL アメニティ 300", null],
    ["ﾚｼﾞﾌﾞｸﾛ M ¥5", null],
    // a keyword inside another label
    ["合計数量 2", "itemCount"],
    ["合計個数 2個", "itemCount"],
    ["お買上数 2", "itemCount"],
    ["お買上商品数 2", "itemCount"],
    ["お買上金額 ¥498", "total"],
    ["値引合計 -100", "discount"],
    ["割引合計 -100", "discount"],
    ["小計値引 -100", "discount"],
    ["値引後合計 ¥398", "total"],
    ["値引後小計 ¥398", "subtotal"],
    ["税合計 ¥40", "tax"],
    ["消費税合計 ¥40", "tax"],
    ["税 8% ¥64", "tax"],
    ["(税 ¥24)", "tax"],
    ["免税 ¥500", null],
    ["ポイント合計 120", "points"],
    ["合計ポイント 120", "points"],
    ["ポイント対象金額 ¥498", "points"],
    ["ポイント値引 -100", "discount"],
    ["お会計番号 12", null],
    ["現計 ¥498", "payable"],
    ["お支払金額 ¥498", "payable"],
    ["お支払い ¥498", "payable"],
    ["お支払い方法 クレジット", null],
    ["領収金額 ¥498", "payable"],
    ["ご利用金額 ¥498", "payable"],
    ["お支払合計 ¥498", "total"],
    ["総合計 ¥498", "total"],
    ["お会計 ¥498", "total"],
    ["ご請求額 ¥498", "total"],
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
    expect(INVOICE_NUMBER_RE.exec("登録番号T0000000000001")?.[0]).toBe("T0000000000001");
    expect(INVOICE_NUMBER_RE.test("T12345")).toBe(false);
  });

  it("extracts phone numbers with or without a label", () => {
    expect(PHONE_RE.exec("TEL:06-0000-0003")?.[1]).toBe("06-0000-0003");
    expect(PHONE_RE.exec("電話 03(0000)0001")?.[1]).toBe("03(0000)0001");
    expect(PHONE_RE.exec("075-000-0005")?.[2]).toBe("075-000-0005");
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
    expect(isAddressLine("東京都港区芝 5")).toBe(true);
    expect(isAddressLine("大阪市中央区難波 5")).toBe(true);
    expect(isAddressLine("青森県")).toBe(true);
  });

  it.each(["北海道牛乳 1L ¥258", "北海道牛乳 258", "北海道牛乳", "青森県産りんご 258円", "青森県八戸市産いか ¥500", "中村屋あんぱん 120", "町村農場バター ¥980"])(
    "does not take the product %s for an address",
    (line) => {
      expect(isAddressLine(line)).toBe(false);
    },
  );

  it("tells a longer word from the label it starts with", () => {
    const products = ["レジャーシート", "レジカゴバッグ", "レジン液", "レジ袋 中", "テーブルクロス", "卓上ミラー", "卓球ラケット", "会員カード ¥500", "伝票ホルダー", "携帯電話ケース", "No.1ポテト", "釣り竿", "釣具セット", "お返し用タオル", "お預かり袋", "割引シール", "クーポンブック", "レシートロール", "領収書用紙"];
    const labels = ["レジ01", "レジ番号 12", "レジNo.12", "レジ担当 田中", "テーブル 12", "卓番 12", "会員番号 123", "会員カード 12345", "会員様", "伝票No 12", "電話番号 03", "No.12", "No.0012 担当 田中", "お釣り", "釣銭 100", "お釣り銭 100", "お返し ¥100", "お預り金 ¥1,000", "お預かり ¥1,000", "値引き ¥50", "値引額 ¥50", "割引券 ¥50", "割引後合計 ¥398", "クーポン利用 ¥50", "レシートNo 12", "領収書"];
    expect(products.filter((line) => !startsLongerWord(line))).toEqual([]);
    expect(labels.filter(startsLongerWord)).toEqual([]);
  });
});
