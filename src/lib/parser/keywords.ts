import { compactText } from "./normalize";
import type { PaymentMethod } from "./types";

/**
 * Japanese receipt vocabulary. Patterns are matched against `compactText()`
 * output, so spaced labels such as `合 計` or `領 収 証` need no special case.
 */
export const KEYWORDS = {
  itemCount: /点数|お?買上げ?点|合計点/,
  taxableBase: /対象/,
  taxIncluded: /内消費税|うち消費税|内税/,
  taxExcluded: /外税/,
  tax: /消費税|税額/,
  subtotal: /小計/,
  total: /合計|お買上|お会計|ご請求|総計/,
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
  "itemCount",
  "taxableBase",
  "taxIncluded",
  "taxExcluded",
  "tax",
  "subtotal",
  "total",
  "paid",
  "change",
  "discount",
  "receiptTitle",
  "phone",
  "postal",
];

export function classifyLine(text: string): KeywordKind | null {
  const compact = compactText(text);
  return PRIORITY.find((kind) => KEYWORDS[kind].test(compact)) ?? null;
}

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
export const META_RE = /^(?:レジ(?![袋ぶブ])|担当|責|扱|店員|伝票|取引|テーブル|卓|人数|会員|お客様|No[.:\d#])|^\d+名様?$|^#\d+/i;

export const REDUCED_TAX_LEGEND_RE = /軽減税率/;

const PREFECTURE_RE = /東京都|北海道|(?:京都|大阪)府|[一-龥]{2,3}県/;
const MUNICIPALITY_RE = /[一-龥ぁ-んァ-ヶ][市区町村郡]/;
const STREET_RE = /\d|丁目|番地|通|上ル|下ル/;

export function isAddressLine(text: string): boolean {
  const compact = compactText(text);
  if (KEYWORDS.postal.test(compact)) return true;
  if (/店$/.test(compact)) return false;
  return PREFECTURE_RE.test(compact) || (MUNICIPALITY_RE.test(compact) && STREET_RE.test(compact));
}
