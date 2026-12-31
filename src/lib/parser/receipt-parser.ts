import { isCalendarDate } from "../calendar-date";
import type { OcrResult } from "../ocr/types";
import {
  extractLooseTrailingAmount,
  extractTrailingAmount,
  parseQuantity,
  stripQuantityTokens,
} from "./amount";
import {
  classifyLine,
  detectPaymentMethod,
  GREETING_RE,
  INVOICE_NUMBER_RE,
  isAddressLine,
  META_RE,
  PHONE_RE,
  REDUCED_TAX_LEGEND_RE,
  type KeywordKind,
} from "./keywords";
import { compactText, normalizeText } from "./normalize";
import type { ParsedItem, ParsedReceipt, ParsedStore, ParsedTotals, TaxRate } from "./types";

// Registers pad single digits with a space (`2024年 5月 3日`), and OCR adds more around the separators.
const TIME_RE = /(午前|午後|AM|PM)? ?(?<!\d)(\d{1,2}) ?(?:: ?(\d{2})|時 ?(\d{1,2}))(?!\d)/i;
const reiwa = (raw: string) => 2018 + (raw === "元" ? 1 : Number(raw));
const DATE_PATTERNS: { re: RegExp; year: (raw: string) => number; needsTime?: boolean }[] = [
  { re: /(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日/, year: Number },
  { re: /(?:令和|(?<![A-Za-z\d])R) ?(元|\d{1,2}) ?[年/.] ?(\d{1,2}) ?[月/.] ?(\d{1,2})(?!\d)/, year: reiwa },
  // `06年` could be Reiwa 6 as well as 2006, and `平成28年` is not 2028.
  { re: /(?<![\dHS]|平成 ?|昭和 ?)([2-9]\d) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日/, year: (raw) => 2000 + Number(raw) },
  { re: /(?<!\d)(\d{4}) ?[/.-] ?(\d{1,2}) ?[/.-] ?(\d{1,2})(?!\d)/, year: Number },
  // A bare `24-05-03` also looks like a block number in an address, so require a time next to it.
  { re: /(?<![\d-])(\d{2})[/.-] ?(\d{1,2})[/.-] ?(\d{1,2})(?![\d-])/, year: (raw) => 2000 + Number(raw), needsTime: true },
];

const NAME_CHAR_RE = /[A-Za-zぁ-んァ-ヶ一-龥ー]/;
const REDUCED_MARKER_RE = /[※*軽]/;
const INLINE_QUANTITY_RE = /\s(?:[×xX]\s*(\d{1,2})|(\d{1,2})\s*[点コ個])$/;

const pad = (n: number) => String(n).padStart(2, "0");

/** `HH:MM` of the time printed after a date, or undefined. */
function readTime(text: string): string | undefined {
  const match = TIME_RE.exec(text);
  if (!match) return undefined;
  const half = match[1]?.toUpperCase();
  let hour = Number(match[2]);
  const minute = Number(match[3] ?? match[4]);
  if (hour > 23 || minute > 59) return undefined;
  if ((half === "午後" || half === "PM") && hour < 12) hour += 12;
  if ((half === "午前" || half === "AM") && hour === 12) hour = 0;
  return `${pad(hour)}:${pad(minute)}`;
}

/** Null when the line prints a date that does not exist (2024年2月31日): no purchase date, but not a name or item either. */
function readDate(text: string): string | null | undefined {
  for (const { re, year, needsTime } of DATE_PATTERNS) {
    const match = re.exec(text);
    if (!match) continue;
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const time = readTime(text.slice(match.index + match[0].length));
    if (needsTime && !time) continue;
    const date = `${year(match[1])}-${pad(month)}-${pad(day)}`;
    if (!isCalendarDate(date)) return null;
    return time ? `${date}T${time}:00+09:00` : date;
  }
  return undefined;
}

/** Extract a purchase date from one normalized line as ISO 8601 (JST when a time is present). */
export function parseDate(text: string): string | undefined {
  return readDate(text) ?? undefined;
}

function parseRate(text: string): TaxRate | undefined {
  const match = /(\d{1,2})\s*%/.exec(text);
  if (!match) return undefined;
  const rate = Number(match[1]);
  return rate === 8 || rate === 10 ? rate : undefined;
}

function isHeaderNoise(text: string, kind: KeywordKind | null): boolean {
  return (
    kind !== null ||
    META_RE.test(compactText(text)) ||
    PHONE_RE.test(text) ||
    GREETING_RE.test(text) ||
    readDate(text) !== undefined
  );
}

interface DraftItem extends ParsedItem {
  reduced: boolean;
}

/** Split the name part of an item line into a clean name, reduced-tax marker and inline quantity. */
function buildItem(rawName: string, price: number, priceMarker: string): DraftItem {
  let name = rawName;
  let reduced = REDUCED_MARKER_RE.test(priceMarker);

  const leading = /^[※*]\s*/.exec(name);
  if (leading) {
    reduced = true;
    name = name.slice(leading[0].length);
  }
  const trailing = /\s*[※*]$|\s軽$/.exec(name);
  if (trailing) {
    reduced = true;
    name = name.slice(0, trailing.index);
  }

  const item: DraftItem = { name: name.trim(), price, reduced };
  const quantity = INLINE_QUANTITY_RE.exec(item.name);
  if (quantity) {
    const count = Number(quantity[1] ?? quantity[2]);
    if (count > 0) {
      item.name = item.name.slice(0, quantity.index).trim();
      item.quantity = count;
      if (price % count === 0) item.unitPrice = price / count;
    }
  }
  return item;
}

interface BodyResult {
  items: DraftItem[];
  firstItemIndex: number;
  endIndex: number;
  unreadable: string[];
}

/** Walk the receipt top-down collecting item lines until the first 小計/合計 line. */
function parseBody(lines: string[]): BodyResult {
  const items: DraftItem[] = [];
  const unreadable: string[] = [];
  let firstItemIndex = -1;
  let endIndex = lines.length;
  let pending: { text: string; index: number } | null = null;

  const dropPending = () => {
    if (pending && firstItemIndex !== -1) unreadable.push(pending.text);
    pending = null;
  };
  const addItem = (item: DraftItem, index: number) => {
    if (firstItemIndex === -1) firstItemIndex = index;
    items.push(item);
  };

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (!text) continue;
    const kind = classifyLine(text);

    if (kind === "subtotal" || kind === "total") {
      if (items.length === 0) continue;
      endIndex = i;
      break;
    }

    if (kind === "discount") {
      const amount = extractTrailingAmount(text)?.amount ?? extractLooseTrailingAmount(text);
      dropPending();
      if (amount !== null && amount !== 0 && items.length > 0) {
        const name = extractTrailingAmount(text)?.rest || text;
        items.push({ name, price: -Math.abs(amount), isDiscount: true, reduced: false });
      }
      continue;
    }

    // Addresses only appear in the header; past the first item a 町/市 is part of a product name.
    if (isHeaderNoise(text, kind) || (items.length === 0 && isAddressLine(text))) {
      dropPending();
      continue;
    }

    const trailing = extractTrailingAmount(text);
    const quantity = parseQuantity(trailing ? trailing.rest : text);

    // `(2点 ×869)` or `3コ X 単298 ¥894`: detail for the item above, or the price of a name-only line
    if (quantity && stripQuantityTokens(trailing ? trailing.rest : text) === "") {
      const held: { text: string; index: number } | null = pending;
      pending = null;
      if (held) {
        const price =
          trailing?.amount ??
          (quantity.quantity !== undefined && quantity.unitPrice !== undefined
            ? quantity.quantity * quantity.unitPrice
            : undefined);
        if (price !== undefined) {
          addItem({ ...buildItem(held.text, price, trailing?.marker ?? ""), ...quantity }, held.index);
        }
      } else if (items.length > 0) {
        const last = items[items.length - 1];
        if (!last.isDiscount) Object.assign(last, quantity);
      }
      continue;
    }

    if (trailing) {
      if (NAME_CHAR_RE.test(trailing.rest)) {
        dropPending();
        addItem(buildItem(trailing.rest, trailing.amount, trailing.marker), i);
      } else if (trailing.rest === "" && pending) {
        // two-line item: name on one line, amount alone on the next
        const held: { text: string; index: number } = pending;
        pending = null;
        addItem(buildItem(held.text, trailing.amount, trailing.marker), held.index);
      }
      continue;
    }

    dropPending();
    if (NAME_CHAR_RE.test(text)) pending = { text, index: i };
  }
  dropPending();

  return { items, firstItemIndex, endIndex, unreadable };
}

function parseStore(header: string[], allLines: string[]): ParsedStore {
  const store: ParsedStore = { name: "" };
  const address: string[] = [];
  let nameIndex = -1;

  header.forEach((text, i) => {
    if (!text) return;
    const kind = classifyLine(text);
    if (isAddressLine(text)) {
      if (address.length < 2) address.push(text);
      return;
    }
    if (isHeaderNoise(text, kind)) return;
    if (nameIndex === -1) {
      store.name = text;
      nameIndex = i;
    } else if (i === nameIndex + 1 && /店$/.test(text)) {
      // branch name printed right under the chain name
      store.name = `${store.name} ${text}`;
    }
  });

  if (address.length > 0) store.address = address.join(" ");

  for (const text of allLines) {
    if (!store.phone) {
      const phone = PHONE_RE.exec(text);
      if (phone) store.phone = phone[1] ?? phone[2];
    }
    if (!store.invoiceNumber) {
      const invoice = INVOICE_NUMBER_RE.exec(compactText(text));
      if (invoice) store.invoiceNumber = invoice[0];
    }
  }
  return store;
}

/** `(8%対象 ¥300 外税 ¥24)`: the tax printed after the taxable base on the same line. */
const TAX_AFTER_BASE_RE = /対象\D*[\d,]+(\D*税.*\d.*)$/;

interface TotalsResult {
  totals: ParsedTotals;
  hasReducedLegend: boolean;
}

function parseTotals(lines: string[]): TotalsResult {
  const totals: ParsedTotals = {};
  const taxByRate: Partial<Record<TaxRate, number>> = {};
  const subtotalByRate: Partial<Record<TaxRate, number>> = {};
  let unratedTax: number | undefined;
  /** 外税, or a sum labelled 税抜. Outranks 内消費税, which such receipts also print as a summary. */
  let taxOnTop = false;
  let contextRate: TaxRate | undefined;
  let hasReducedLegend = false;
  let sawPaidLabel = false;

  for (const text of lines) {
    if (!text) continue;
    const compact = compactText(text);
    const kind = classifyLine(TAX_AFTER_BASE_RE.exec(compact)?.[1] ?? "") ?? classifyLine(text);
    const method = detectPaymentMethod(text);
    const amount = extractTrailingAmount(text)?.amount ?? (kind || method ? extractLooseTrailingAmount(text) : null);
    const beforeTax = /税[抜別]/.test(compact);

    if (REDUCED_TAX_LEGEND_RE.test(compact)) hasReducedLegend = true;
    if (method && (!totals.paymentMethod || totals.paymentMethod === "cash")) totals.paymentMethod = method;

    switch (kind) {
      case "itemCount": {
        const count = /(\d+)点?$/.exec(compact);
        if (count) totals.itemCount = Number(count[1]);
        break;
      }
      case "taxableBase":
        contextRate = parseRate(compact) ?? contextRate;
        break;
      case "taxIncluded":
      case "taxExcluded":
      case "tax": {
        if (kind === "taxIncluded") totals.taxIncluded = true;
        if (kind === "taxExcluded") taxOnTop = true;
        if (amount === null) break;
        const rate = parseRate(compact) ?? contextRate;
        if (rate) taxByRate[rate] ??= amount;
        else unratedTax ??= amount;
        contextRate = undefined;
        break;
      }
      case "subtotal": {
        if (beforeTax) taxOnTop = true;
        if (amount === null) break;
        const rate = parseRate(compact);
        if (rate) subtotalByRate[rate] ??= amount;
        else totals.subtotal ??= amount;
        break;
      }
      case "total":
        if (beforeTax) taxOnTop = true;
        if (amount === null) break;
        if (beforeTax) {
          totals.subtotal ??= amount;
          break;
        }
        if (totals.total === undefined || /税込/.test(compact)) totals.total = amount;
        if (/税込/.test(compact)) totals.taxIncluded ??= true;
        break;
      case "paid":
        sawPaidLabel = true;
        if (amount !== null) totals.paid ??= amount;
        break;
      case "change":
        if (amount !== null) totals.change ??= amount;
        break;
      case "discount":
        if (amount !== null) totals.discount = (totals.discount ?? 0) - Math.abs(amount);
        break;
      default:
        if (method === "cash" && amount !== null) totals.paid ??= amount;
    }
  }

  const rated = Object.values(taxByRate);
  if (rated.length > 0) {
    totals.taxByRate = taxByRate;
    totals.tax = rated.reduce((sum, v) => sum + v, 0);
  } else if (unratedTax !== undefined) {
    totals.tax = unratedTax;
  }

  const subtotals = Object.values(subtotalByRate);
  if (subtotals.length > 0) totals.subtotal ??= subtotals.reduce((sum, v) => sum + v, 0);

  if (!totals.paymentMethod && sawPaidLabel) totals.paymentMethod = "cash";
  const addsUp =
    totals.subtotal !== undefined &&
    totals.tax !== undefined &&
    totals.subtotal + totals.tax + (totals.discount ?? 0) === totals.total;
  if (taxOnTop || addsUp) totals.taxIncluded = false;
  return { totals, hasReducedLegend };
}

const near = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) <= 1;

/** Cross-check the amounts and the header. Also run again after the user corrects a receipt. */
export function scoreReceipt(
  store: ParsedStore,
  purchasedAt: string | undefined,
  items: ParsedItem[],
  totals: ParsedTotals,
) {
  const warnings: string[] = [];
  let confidence = 0;

  const sum = items.reduce((acc, item) => acc + item.price, 0) + (totals.discount ?? 0);
  if (items.length === 0) {
    warnings.push("품목을 한 줄도 읽지 못했습니다.");
  } else if (
    near(sum, totals.subtotal) ||
    near(sum, totals.total) ||
    (totals.total !== undefined && near(sum + (totals.tax ?? 0), totals.total))
  ) {
    confidence += 0.4;
  } else {
    const target = totals.subtotal ?? totals.total;
    warnings.push(
      target === undefined
        ? "소계/합계를 찾지 못해 품목 합계를 검증하지 못했습니다."
        : `품목 합계(${sum}엔)가 영수증의 소계/합계(${target}엔)와 맞지 않습니다.`,
    );
  }

  if (totals.total === undefined) {
    warnings.push("합계 금액을 찾지 못했습니다.");
  } else {
    confidence += 0.1;
    const beforeTax = totals.subtotal === undefined ? undefined : totals.subtotal + (totals.discount ?? 0);
    const agrees =
      beforeTax === undefined ||
      (totals.tax === undefined
        ? totals.total >= beforeTax - 1 && totals.total <= beforeTax * 1.1 + 1
        : near(beforeTax + totals.tax, totals.total) || (totals.taxIncluded !== false && near(beforeTax, totals.total)));
    if (!agrees) warnings.push("소계와 소비세를 더한 값이 합계와 다릅니다.");
    if (totals.paid !== undefined) {
      if (totals.paid - (totals.change ?? 0) === totals.total) confidence += 0.2;
      else warnings.push("받은 금액에서 거스름돈을 뺀 값이 합계와 다릅니다.");
    } else if (!agrees) {
      // already warned about: the total gets no credit without a payment that backs it
    } else if (totals.paymentMethod && totals.paymentMethod !== "cash") {
      confidence += 0.2;
    } else {
      // nothing to cross-check the total against: neither a pass nor a failure
      confidence += 0.1;
    }
  }

  if (store.name) confidence += 0.15;
  else warnings.push("가게 이름을 찾지 못했습니다.");

  if (purchasedAt) confidence += 0.15;
  else warnings.push("구매 날짜를 찾지 못했습니다.");

  return { confidence: Math.round(confidence * 100) / 100, warnings };
}

/**
 * Rule-based parser for Japanese receipts. Never throws: messy input yields a
 * best-effort result with a low `confidence` and `warnings` describing what
 * could not be verified.
 */
export function parseReceipt(ocr: OcrResult): ParsedReceipt {
  const rawLines = (ocr?.lines ?? []).map((line) => line?.text ?? "");
  const lines = rawLines.map(normalizeText);

  const body = parseBody(lines);
  const headerEnd = body.firstItemIndex !== -1 ? body.firstItemIndex : body.endIndex;
  const store = parseStore(lines.slice(0, headerEnd), lines);
  const { totals, hasReducedLegend } = parseTotals(lines.slice(body.items.length > 0 ? body.endIndex : 0));

  let purchasedAt: string | undefined;
  for (const text of lines) {
    if (isAddressLine(text) || PHONE_RE.test(text)) continue;
    purchasedAt = parseDate(text);
    if (purchasedAt) break;
  }

  // Tax rates are only assigned when the receipt actually distinguishes reduced-rate items.
  const usesReducedTax = hasReducedLegend || body.items.some((item) => item.reduced);
  const items: ParsedItem[] = body.items.map(({ reduced, ...item }) =>
    usesReducedTax && !item.isDiscount ? { ...item, taxRate: reduced ? 8 : 10 } : item,
  );

  const { confidence, warnings } = scoreReceipt(store, purchasedAt, items, totals);
  for (const text of body.unreadable) warnings.push(`금액을 읽지 못한 줄이 있습니다: ${text}`);

  return { store, purchasedAt, items, totals, currency: "JPY", confidence, warnings, rawLines };
}
