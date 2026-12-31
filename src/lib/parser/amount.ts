import { normalizeText } from "./normalize";

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)`;
const AMOUNT = String.raw`-?¥?-?${NUMBER}円?-?`;
/** Markers printed next to a price: reduced-tax (※ * 軽) and tax-class notes (内 外 非 込 税込 税抜 内税). */
const MARKER = String.raw`(?:税[込抜別]|[内外]税|[※*軽内外非込])?`;

const AMOUNT_RE = new RegExp(String.raw`^\(?(${AMOUNT})\)?$`);
const TRAILING_RE = new RegExp(
  String.raw`(?:^|\s|(?<=[^\d,\s¥-])(?=-?¥))(${MARKER})\(?(${AMOUNT})\)?[ (]*(${MARKER})\)?$`,
);
const LOOSE_TRAILING_RE = new RegExp(String.raw`(-?¥?-?${NUMBER})円?-?\)?$`);

/** More digits than this is a phone number, barcode or invoice number, not a price. */
const MAX_DIGITS = 7;

function toNumber(token: string): number | null {
  const digits = token.replace(/[^\d]/g, "");
  if (digits.length === 0 || digits.length > MAX_DIGITS) return null;
  const value = Number(digits);
  // "-120", "¥-120", "-¥120" and the trailing-minus form "120-" are all negative
  return token.includes("-") ? -value : value;
}

/** Parse a token that is an amount and nothing else: `¥1,234`, `1,234円`, `1234`, `-120`, `▲120`. */
export function parseAmount(input: string): number | null {
  const match = AMOUNT_RE.exec(normalizeText(input));
  return match ? toNumber(match[1]) : null;
}

export interface TrailingAmount {
  amount: number;
  /** The line with the amount (and its marker) removed. */
  rest: string;
  /** Marker glued to the amount, e.g. the `※` of `※138` or the `軽` of `¥150軽`. */
  marker: string;
}

/** Take the rightmost token of a line when it is an amount. */
export function extractTrailingAmount(input: string): TrailingAmount | null {
  const text = normalizeText(input);
  const match = TRAILING_RE.exec(text);
  if (!match) return null;
  const amount = toNumber(match[2]);
  if (amount === null) return null;
  return { amount, rest: text.slice(0, match.index).trim(), marker: match[1] || match[3] };
}

/** Last number on a line even when glued to a label (`合計829`). Only for known totals lines. */
export function extractLooseTrailingAmount(input: string): number | null {
  const match = LOOSE_TRAILING_RE.exec(normalizeText(input));
  return match ? toNumber(match[1]) : null;
}

export interface QuantityInfo {
  quantity?: number;
  unitPrice?: number;
}

const COUNT_RE = /(?:^|[\s(×xX])(\d{1,3})\s*[点コ個ケ](?=$|[\s)×xX@])/;
// the lookahead keeps `単3アルカリ乾電池` (AA battery) from reading as a unit price
const UNIT_PRICE_RE = new RegExp(String.raw`(?:@|単価?)\s*¥?(${NUMBER})(?=$|[\s)円×xX])`);
/** `2 × ¥198`, `2×198`: the first number is the count when only the second one can be a price. */
const COUNT_FIRST_RE = new RegExp(String.raw`(?:^|[\s(])(\d{1,2})\s*[×xX]\s*(?:([@¥単][価¥\s]*)?(${NUMBER})(円)?)`);
const TIMES_RE = new RegExp(String.raw`(?:^|[\s\d点コ個ケ円(])[×xX]\s*¥?(${NUMBER})(?!\d|\s*[点コ個ケ])`);

/**
 * Read quantity markers: `2点`, `2コ`, `×2`, `@198`, `2点 ×198`, `3コ X 単298`.
 * `×N` is the quantity unless a count (`2点`, or the 2 of `2 × ¥198`) is
 * already present, in which case it is the unit price.
 */
export function parseQuantity(input: string): QuantityInfo | null {
  const text = normalizeText(input);
  const info: QuantityInfo = {};

  const count = COUNT_RE.exec(text);
  if (count) info.quantity = Number(count[1]);
  const countFirst = COUNT_FIRST_RE.exec(text);
  if (countFirst) {
    const price = Number(countFirst[3].replace(/,/g, ""));
    if (countFirst[2] || countFirst[4] || price > 99) return { quantity: Number(countFirst[1]), unitPrice: price };
  }

  const unit = UNIT_PRICE_RE.exec(text);
  if (unit) info.unitPrice = Number(unit[1].replace(/,/g, ""));

  const times = TIMES_RE.exec(text);
  if (times) {
    const value = Number(times[1].replace(/,/g, ""));
    if (info.quantity === undefined) info.quantity = value;
    else if (info.unitPrice === undefined) info.unitPrice = value;
  }

  return info.quantity === undefined && info.unitPrice === undefined ? null : info;
}

/** What is left of a line once every quantity/price token is removed. Empty = pure quantity line. */
export function stripQuantityTokens(input: string): string {
  return normalizeText(input)
    .replace(/\d{1,3}\s*[点コ個ケ]/g, "")
    .replace(/単価?|[@×xX¥円()]/g, "")
    .replace(/[\d,\s-]/g, "");
}
