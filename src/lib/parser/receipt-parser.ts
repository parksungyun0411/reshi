import { isCalendarDate } from "../calendar-date";
import type { OcrResult } from "../ocr/types";
import {
  extractLooseTrailingAmount,
  extractTrailingAmount,
  parseQuantity,
  type QuantityInfo,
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
  startsLongerWord,
  TAX_LINE_RE,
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
    // `卵 10個 ¥258` is a pack of 10
    if (count > 0 && (quantity[1] || price % count === 0)) {
      item.name = item.name.slice(0, quantity.index).trim();
      item.quantity = count;
      if (price % count === 0) item.unitPrice = price / count;
    }
  }
  return item;
}

const discountSum = (items: ParsedItem[]) => items.reduce((sum, item) => sum + (item.isDiscount ? item.price : 0), 0);

/** `値引合計 -100`: the discounts already read, printed once more. */
function repeatsDiscounts(text: string, amount: number, read: number): boolean {
  return /[計額]/.test(text) && -Math.abs(amount) === read;
}

interface BodyResult {
  items: DraftItem[];
  firstItemIndex: number;
  endIndex: number;
  unreadable: string[];
  /** Tax lines printed between the items and the first 小計/合計. */
  taxLines: string[];
}

/** A name line whose price has not been printed yet. */
interface PendingItem {
  text: string;
  index: number;
  quantity?: QuantityInfo;
}

/** Walk the receipt top-down collecting item lines until the first 小計/合計 line. */
function parseBody(lines: string[]): BodyResult {
  const items: DraftItem[] = [];
  const unreadable: string[] = [];
  const taxLines: string[] = [];
  let firstItemIndex = -1;
  let endIndex = lines.length;
  let pending: PendingItem | null = null;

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
    const lastAmount = extractTrailingAmount(text);
    // the 2 of `198 × 2` is no price
    const isQuantity = lastAmount && /[×xX]$/.test(lastAmount.rest) && stripQuantityTokens(text) === "";
    const trailing = isQuantity ? null : lastAmount;
    const isTaxLine = TAX_LINE_RE.test(compactText(text));
    const label = classifyLine(text);
    // `ラーメン 内税 ¥900` is a product
    const isTaxedItem = !isTaxLine && (label === "tax" || label === "taxIncluded" || label === "taxExcluded");
    const price = trailing ?? extractTrailingAmount(lines[i + 1] ?? "");
    const isPriced = price !== null && price.amount > 0 && (trailing !== null || price.rest === "");
    const isProduct = isPriced && (isTaxedItem || startsLongerWord(text));
    const kind = isProduct ? null : label;

    // Without either line, the payment printed under the tax ends the items.
    if (kind === "subtotal" || kind === "total" || kind === "payable" || (taxLines.length > 0 && detectPaymentMethod(text))) {
      if (items.length === 0) continue;
      endIndex = i;
      break;
    }

    if (kind === "discount") {
      const amount = trailing?.amount ?? extractLooseTrailingAmount(text);
      dropPending();
      if (amount !== null && amount !== 0 && items.length > 0 && !repeatsDiscounts(text, amount, discountSum(items))) {
        const name = trailing?.rest || text;
        items.push({ name, price: -Math.abs(amount), isDiscount: true, reduced: false });
      }
      continue;
    }

    // Addresses only appear in the header; past the first item a 町/市 is part of a product name.
    if (isTaxLine || (!isProduct && isHeaderNoise(text, kind)) || (items.length === 0 && isAddressLine(text))) {
      dropPending();
      if (isTaxLine && items.length > 0) taxLines.push(text);
      continue;
    }

    const quantity = parseQuantity(trailing ? trailing.rest : text);

    // `(2点 ×869)` or `3コ X 単298 ¥894`: detail for the item above, or the price of a name-only line
    if (quantity && stripQuantityTokens(trailing ? trailing.rest : text) === "") {
      const held = pending as PendingItem | null;
      pending = null;
      if (held) {
        const price =
          trailing?.amount ??
          (quantity.quantity !== undefined && quantity.unitPrice !== undefined
            ? quantity.quantity * quantity.unitPrice
            : undefined);
        if (price !== undefined) {
          addItem({ ...buildItem(held.text, price, trailing?.marker ?? ""), ...quantity }, held.index);
        } else {
          pending = { ...held, quantity };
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
        const held: PendingItem = pending;
        pending = null;
        addItem({ ...buildItem(held.text, trailing.amount, trailing.marker), ...held.quantity }, held.index);
      }
      continue;
    }

    dropPending();
    if (NAME_CHAR_RE.test(text)) pending = { text, index: i };
  }
  dropPending();

  return { items, firstItemIndex, endIndex, unreadable, taxLines };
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
    // `釣具のポイント` is a store, `レシートをお持ちください` is not
    const isName = startsLongerWord(text) && !/を|ます|くださ/.test(text);
    if (!isName && isHeaderNoise(text, kind)) return;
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

/** Before a tax printed after another amount: `合計 ¥544 (内消費税等 ¥44)`, `(8%対象 ¥300 外税 ¥24)`. */
const SECOND_AMOUNT_RE = /(?<=\d円?\)?)(?!円) ?(?=\(?[^\d()%]*(?:消費税|[内外]税|税額|(?<!\p{L})税(?!\p{L})).*\d)/u;

/** Normalized line, with a tax printed after a total or a 対象 as a line of its own. The tax of a single item is left out. */
function splitTax(line: string): string[] {
  const [first, ...taxes] = normalizeText(line).split(SECOND_AMOUNT_RE);
  return classifyLine(first) || TAX_LINE_RE.test(compactText(first)) ? [first, ...taxes] : [first];
}

const BEFORE_TAX_RE = /税[抜別]|本体|\(外/;
const AFTER_TAX_RE = /税込|\(内/;

/** What is printed under one label: a single amount, one for each tax rate, or both. */
interface Printed {
  all?: number;
  byRate: Partial<Record<TaxRate, number>>;
}

function add(printed: Printed, amount: number, rate: TaxRate | undefined) {
  if (rate) printed.byRate[rate] ??= amount;
  else printed.all ??= amount;
}

function sumOf({ all, byRate }: Printed): number | undefined {
  const rated = Object.values(byRate);
  return all ?? (rated.length > 0 ? rated.reduce((sum, amount) => sum + amount, 0) : undefined);
}

interface TotalsResult {
  totals: ParsedTotals;
  hasReducedLegend: boolean;
}

/** Collect every amount under its label, then compare them with the item sum to tell what each one is. */
function parseTotals(lines: string[], items: ParsedItem[]): TotalsResult {
  const pricesSum = items.length > 0 ? itemSum(items) : undefined;
  const totals: ParsedTotals = {};
  const nothing = (): Printed => ({ byRate: {} });
  const taxes = { taxExcluded: nothing(), tax: nothing(), taxIncluded: nothing() };
  const sums = {
    subtotal: { plain: nothing(), beforeTax: nothing(), afterTax: nothing() },
    total: { plain: nothing(), beforeTax: nothing(), afterTax: nothing() },
  };
  const plainTotals: number[] = [];
  let payable: number | undefined;
  /** Rates of the `8%対象`, `8%税込`, `小計(8%)` lines whose tax has not been printed yet. */
  let baseRates: TaxRate[] = [];
  let sawTaxOnTop = false;
  let sawTaxInside = false;
  let sawZeroTax = false;
  let hasReducedLegend = false;
  let sawPaidLabel = false;

  for (const [index, text] of lines.entries()) {
    if (!text) continue;
    const compact = compactText(text);
    const kind = classifyLine(text);
    const method = detectPaymentMethod(text);
    const amount = extractTrailingAmount(text)?.amount ?? (kind || method ? extractLooseTrailingAmount(text) : null);
    const rate = parseRate(compact);

    if (REDUCED_TAX_LEGEND_RE.test(compact)) hasReducedLegend = true;
    if (method && (!totals.paymentMethod || totals.paymentMethod === "cash")) totals.paymentMethod = method;

    const isBase = kind === "taxableBase" || kind === "subtotal" || kind === "total" || (kind === null && amount !== null);
    // not `※印は軽減税率(8%)対象商品です`
    if (rate && isBase && !(amount === null && REDUCED_TAX_LEGEND_RE.test(compact))) {
      baseRates = baseRates.includes(rate) ? [rate] : [...baseRates, rate];
    }

    switch (kind) {
      case "itemCount": {
        const count = /(\d+)[点個コ]?$/.exec(compact);
        if (count) totals.itemCount = Number(count[1]);
        break;
      }
      case "taxIncluded":
      case "taxExcluded":
      case "tax": {
        // Under several base lines there is either one tax for each, or one for all of them.
        const letters = (line: string) => line.replace(/円|[^\p{L}]/gu, "");
        const next = lines.slice(index).findIndex((line) => letters(line) !== letters(text) || parseRate(line));
        const isForAll = baseRates.length > 1 && baseRates.length !== (next === -1 ? lines.length - index : next);
        const taxRate = rate ?? (isForAll ? undefined : baseRates[0]);
        baseRates = rate || isForAll ? [] : baseRates.slice(1);
        if (amount === 0) {
          sawZeroTax = true;
          break;
        }
        if (kind === "taxIncluded") sawTaxInside = true;
        if (kind === "taxExcluded") sawTaxOnTop = true;
        if (amount !== null) add(taxes[kind], amount, taxRate);
        break;
      }
      case "subtotal":
      case "total": {
        const side = BEFORE_TAX_RE.test(compact) ? "beforeTax" : AFTER_TAX_RE.test(compact) ? "afterTax" : "plain";
        if (side === "afterTax" && kind === "subtotal") sawTaxInside = true;
        if (amount === null) break;
        add(sums[kind][side], amount, rate);
        if (kind === "total" && !rate) {
          // a tax printed further down is for all of it, unless a rate comes with it
          baseRates = [];
          if (side === "plain") plainTotals.push(amount);
        }
        break;
      }
      case "payable":
        payable ??= amount ?? undefined;
        break;
      case "paid":
        sawPaidLabel = true;
        if (amount !== null) totals.paid ??= amount;
        break;
      case "change":
        if (amount !== null) totals.change ??= amount;
        break;
      case "discount":
        if (amount !== null && !repeatsDiscounts(text, amount, totals.discount ?? discountSum(items))) {
          totals.discount = (totals.discount ?? 0) - Math.abs(amount);
        }
        break;
      default:
        if (method === "cash" && amount !== null) totals.paid ??= amount;
    }
  }
  if (!totals.paymentMethod && sawPaidLabel) totals.paymentMethod = "cash";

  // 外税 first: receipts that add the tax often print it once more in a 内消費税 summary.
  const printedTax = [taxes.taxExcluded, taxes.tax, taxes.taxIncluded].find((printed) => sumOf(printed) !== undefined);
  const taxByRate = { ...taxes.taxIncluded.byRate, ...taxes.tax.byRate, ...taxes.taxExcluded.byRate };
  const ratedTax = sumOf({ byRate: taxByRate });
  const tax = printedTax?.all ?? ratedTax ?? (sawZeroTax ? 0 : undefined);
  totals.tax = tax;
  if (ratedTax !== undefined && ratedTax === tax) totals.taxByRate = taxByRate;

  const discount = totals.discount ?? 0;
  const firstTotal = plainTotals[0];
  /** What the 合計 should be: `合計 ¥500 / 消費税 ¥44 / 総合計 ¥544` prints another one first. */
  const charged = pricesSum === undefined ? undefined : pricesSum + discount;
  const expected = (tax ? [(charged ?? NaN) + tax, firstTotal + tax, charged] : [charged]).find(
    (amount) => amount !== undefined && plainTotals.includes(amount),
  );
  const total =
    sums.total.afterTax.all ??
    expected ??
    firstTotal ??
    sumOf(sums.total.afterTax) ??
    sumOf(sums.total.plain) ??
    payable;
  totals.total = total;

  const subtotal = sumOf(sums.subtotal.plain);
  const beforeTax = sumOf(sums.subtotal.beforeTax);
  const afterTax = sumOf(sums.subtotal.afterTax);
  const totalBeforeTax = sumOf(sums.total.beforeTax) ?? (tax && total === firstTotal + tax ? firstTotal : undefined);

  const isApartByTax = (low: number | undefined, high: number | undefined) =>
    low !== undefined && high !== undefined && high >= low * 1.08 - 1 && high <= low * 1.1 + 1;
  /** Whether the tax is added to the prices that make up `sum`. Undefined when no other amount tells. */
  const isTaxAddedTo = (sum: number | undefined): boolean | undefined => {
    if (sum === undefined) return undefined;
    const charged = sum + discount;
    if (tax && (charged + tax === total || sum + tax === afterTax)) return true;
    if (charged === total || sum === afterTax) return false;
    if (sum === beforeTax || charged === totalBeforeTax) return true;
    if (tax) return sum - tax === beforeTax || charged - tax === totalBeforeTax ? false : undefined;
    if (subtotal !== undefined && sum !== subtotal) return undefined;
    // The tax itself was not read, but the sums are as far apart as it would make them.
    if (isApartByTax(charged, total) || isApartByTax(sum, afterTax)) return true;
    if (isApartByTax(beforeTax, sum) || isApartByTax(totalBeforeTax, charged)) return false;
    // With a 小計 that matches, no item is missing: some of the prices are without the tax.
    return sum === subtotal && total !== undefined && total > charged && total < charged * 1.08 ? true : undefined;
  };
  // A 外税 amount says it by itself, unless the receipt also has 内税 items.
  const addsTax = (tax && sumOf(taxes.taxExcluded) === tax) || (isTaxAddedTo(pricesSum) ?? isTaxAddedTo(subtotal));

  if (tax) totals.taxIncluded = addsTax === undefined ? undefined : !addsTax;
  else if (addsTax || sawTaxOnTop) totals.taxIncluded = false;
  // a 合計(税込) says nothing about the prices unless they add up to it
  else if (sawTaxInside || (charged === total && sumOf(sums.total.afterTax) !== undefined)) totals.taxIncluded = true;

  // The one that adds up the prices as they are printed, not one worked out from them.
  const added = beforeTax ?? totalBeforeTax;
  totals.subtotal = subtotal ?? (addsTax === false ? afterTax : addsTax ? added : (afterTax ?? added));
  return { totals, hasReducedLegend };
}

const itemSum = (items: ParsedItem[]) => items.reduce((sum, item) => sum + item.price, 0);

/** Whether the tax is 8 to 10% of the prices, give or take a yen for every item it was rounded on. */
export function isTaxInRange({ items, totals: { tax = 0, taxIncluded, discount = 0 } }: Pick<ParsedReceipt, "items" | "totals">) {
  const charged = itemSum(items) + discount;
  const slack = Math.max(2, items.length);
  const low = taxIncluded === false ? charged * 0.08 : (charged * 8) / 108;
  const high = taxIncluded ? (charged * 10) / 110 : charged * 0.1;
  return tax >= low - slack && tax <= high + slack;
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

  const { subtotal, tax, taxByRate, taxIncluded, total, discount = 0 } = totals;
  /** Whether `sum` leads to the printed total: as it is, with the tax on top, or with the tax of one rate on top. */
  const reachesTotal = (sum: number) => {
    if (total === undefined) return false;
    if (tax === undefined) return total >= sum + discount - 1 && total <= (sum + discount) * 1.1 + 1;
    const added = taxIncluded === false ? [tax] : [0, tax, ...(taxIncluded ? [] : Object.values(taxByRate ?? {}))];
    return added.some((amount) => near(sum + discount + amount, total));
  };

  const sum = itemSum(items);
  const itemsAddUp =
    near(sum, subtotal) ||
    near(sum + discount, subtotal) ||
    near(sum + discount, total) ||
    (tax !== undefined && reachesTotal(sum));
  if (items.length === 0) {
    warnings.push("품목을 한 줄도 읽지 못했습니다.");
  } else if (itemsAddUp) {
    confidence += 0.4;
  } else if (subtotal === undefined && tax === undefined && taxIncluded === false && reachesTotal(sum)) {
    // apart by as much as a tax that was not read: neither a pass nor a failure
    confidence += 0.2;
  } else {
    const target = subtotal ?? total;
    warnings.push(
      target === undefined
        ? "소계/합계를 찾지 못해 품목 합계를 검증하지 못했습니다."
        : `품목 합계(${sum + discount}엔)가 영수증의 소계/합계(${target}엔)와 맞지 않습니다.`,
    );
  }

  if (total === undefined) {
    warnings.push("합계 금액을 찾지 못했습니다.");
  } else {
    confidence += 0.1;
    // Without a 小計 the items stand in for it, unless they were already warned about.
    const agrees = subtotal === undefined ? !itemsAddUp || tax === undefined || reachesTotal(sum) : reachesTotal(subtotal);
    if (!agrees) warnings.push("소계와 소비세를 더한 값이 합계와 다릅니다.");
    else if (tax && taxIncluded !== false && itemsAddUp && !isTaxInRange({ items, totals })) {
      warnings.push(`소비세(${tax}엔)가 품목 금액의 8~10%와 맞지 않습니다.`);
    }
    if (totals.paid !== undefined) {
      if (totals.paid - (totals.change ?? 0) === total) confidence += 0.2;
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
  const lines = rawLines.flatMap(splitTax);

  const body = parseBody(lines);
  const headerEnd = body.firstItemIndex !== -1 ? body.firstItemIndex : body.endIndex;
  const store = parseStore(lines.slice(0, headerEnd), lines);
  const { totals, hasReducedLegend } =
    body.items.length > 0
      ? parseTotals([...body.taxLines, ...lines.slice(body.endIndex)], body.items)
      : parseTotals(lines, []);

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
