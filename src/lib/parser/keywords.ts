import { extractTrailingAmount } from "./amount";
import { compactText } from "./normalize";
import type { PaymentMethod } from "./types";

/**
 * Japanese receipt vocabulary. Patterns are matched against `compactText()`
 * output, so spaced labels such as `合 計` or `領 収 証` need no special case.
 */
export const KEYWORDS = {
  points: /(?:獲得|付与|今回|前回|累計|保有|有効|合計)ポイント|ポイント(?:合計|残高|対象|付与|獲得|数|累計)/,
  itemCount: /点数|個数|数量|商品数|買上げ?[点数]|合計点/,
  taxableBase: /対象/,
  taxIncluded: /(?:内|うち)、?消費税|内税/,
  taxExcluded: /外税/,
  tax: /消費税|税額|税合計|(?<!\p{L})税(?:等|計)?(?!\p{L})/u,
  subtotal: /小計(?!値引|割引)/,
  total: /(?<!値引き?|割引き?|クーポン)合計(?!値引|割引)|税[込抜別]計|お買上|お会計(?!番|No)|ご請求|総計/,
  /** The amount charged under another name. Only stands in for a 合計 that is not there. */
  payable: /現計|お支払い?(?:金?額|総額)?(?!\p{L})|領収金?額|請求金?額|ご利用(?:金?額)/u,
  paid: /お?預か?り/,
  change: /お?釣り?銭?|おつり|お返し/,
  discount: /値引|割引|クーポン/,
  receiptTitle: /領収[書証]|レシート/,
  phone: /(?:^|[^A-Za-z])TEL|電話|☎/i,
  postal: /〒/,
  invoice: /登録番号|T\d{13}/,
} as const;

export type KeywordKind = keyof typeof KEYWORDS;

/** Most specific first: `お買上点数` is a count, `8%対象` a taxable base, `内消費税` an included tax. */
const PRIORITY: KeywordKind[] = [
  "invoice",
  "points",
  "itemCount",
  "taxableBase",
  "taxIncluded",
  "taxExcluded",
  "tax",
  "subtotal",
  "total",
  "payable",
  "paid",
  "change",
  "discount",
  "receiptTitle",
  "phone",
  "postal",
];

/** `小計(外税)`, `ラーメン(内税)`: how the price next to it is printed, not an amount of tax. */
const PRICE_NOTE_RE = /\([内外]税[\d%]*\)/g;

export function classifyLine(text: string): KeywordKind | null {
  const compact = compactText(text);
  const find = (label: string) => PRIORITY.find((kind) => KEYWORDS[kind].test(label)) ?? null;
  const label = compact.replace(PRICE_NOTE_RE, "").replace(/円$/, "");
  const kind = find(label);
  // `(内税) ¥44` and `消費税(内税) ¥44` are the tax itself
  return kind === "tax" || !/\p{L}/u.test(label) ? find(compact) : kind;
}

/** `8%対象`, `外税額`, `税抜金額`, `8% ¥300`: made up of tax words only, as opposed to a product with 内税 next to its name. */
export const TAX_LINE_RE = /^(?=.*(?:税|対象|本体|(?<!\d)(?:8|10)%))[\d%.,、:¥円()※*\-うち内外消費税等額計合小対象課率標準軽減込抜別相当分及び地方適用金価格本体]+$/;

export const PAYMENT_KEYWORDS: { method: PaymentMethod; pattern: RegExp }[] = [
  { method: "qr", pattern: /PayPay|ペイペイ|楽天ペイ|d払い|auPAY|メルペイ|LINEPay|QR決済|コード決済/i },
  { method: "emoney", pattern: /電子マネー|交通系|Suica|PASMO|ICOCA|nanaco|WAON|QUICPay|楽天Edy|(?:^|[^A-Za-z])iD(?:$|[^A-Za-z])/i },
  { method: "credit", pattern: /クレジット|クレカ|VISA|Master|JCB|AMEX/i },
  { method: "cash", pattern: /現金/ },
];

export function detectPaymentMethod(text: string): PaymentMethod | null {
  const compact = compactText(text);
  return PAYMENT_KEYWORDS.find(({ pattern }) => pattern.test(compact))?.method ?? null;
}

export const INVOICE_NUMBER_RE = /T\d{13}/;

/** `TEL 03-0000-0001`, `電話:03(0000)0001`, or a bare phone number alone on a line. */
export const PHONE_RE = /(?:TEL|電話|☎)[\s:]*(\(?0\d{1,4}\)?[-(]?\d{1,4}[-)]?\d{3,4})|^(\(?0\d{1,4}\)?[-(]\d{1,4}[-)]\d{3,4})$/i;

export const GREETING_RE = /いらっしゃいませ|ご来店|ありがとうござい|毎度|また(?:の)?お越し|お買い?上げ?(?:いただき|頂き)|お待ちして/;

/** Register / staff / table lines that carry numbers but are never items. */
export const META_RE = /^(?:レジ(?![袋ぶブ])|担当|責|扱|店員|伝票|取引|テーブル|卓|人数|会員|お客様|No[.:\d#])|番号[.:]?\d*$|^\d+名様?$|^#\d+/i;

const LONGER_WORD_RE = new RegExp(
  "(?:^(?:レジ|テーブル|卓|会員|伝票|No[.:]?\\d+)|電話|レシート|領収[書証]|釣り?|お返し|預か?り|[値割]引き?|クーポン)" +
    // what a label goes on with, or its end
    "(?!番|No|ID|コード|名|様|担当|係|レジ|カード(?!.*[¥円])|[きり銭金額計合券分率後済]|利用|使用|適用|対象|[値割]引|クーポン|ポイント|[^\\p{L}]|$)",
  "u",
);

/** `レジャーシート`, `テーブルクロス`, `釣り竿`, `割引シール`: a product whose name only starts like a label. */
export function startsLongerWord(text: string): boolean {
  return LONGER_WORD_RE.test(compactText(text));
}

export const REDUCED_TAX_LEGEND_RE = /軽減税率/;

const PREFECTURE_RE = /(?:東京都|北海道|(?:京都|大阪)府|[一-龥]{2,3}県)(?:$|.*[市区町村郡])/;
const MUNICIPALITY_RE = /[一-龥ぁ-んァ-ヶ][市区町村郡]/;
const STREET_RE = /\d|丁目|番地|通|上ル|下ル/;

export function isAddressLine(text: string): boolean {
  if (KEYWORDS.postal.test(text)) return true;
  // `北海道牛乳 ¥258` is a product. A short bare number is more likely a block: `大阪市中央区難波 5`
  const price = extractTrailingAmount(text);
  if (price && /[¥円]/.test(text)) return false;
  const compact = compactText(price && price.amount > 99 ? price.rest : text);
  if (/店$/.test(compact)) return false;
  return PREFECTURE_RE.test(compact) || (MUNICIPALITY_RE.test(compact) && STREET_RE.test(compact));
}
