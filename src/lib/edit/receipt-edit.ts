import { isCalendarDate } from "../calendar-date";
import type { ReceiptRecord } from "../db/db";
import { normalizeText } from "../parser/normalize";
import { isTaxInRange, scoreReceipt } from "../parser/receipt-parser";
import type { ParsedItem, ParsedReceipt, ParsedTotals, PaymentMethod } from "../parser/types";
import { computeShares, totalFromItems } from "../split/receipt-split";

export type AmountField = "subtotal" | "discount" | "tax" | "total" | "paid" | "change";
export const AMOUNT_FIELDS: AmountField[] = ["subtotal", "discount", "tax", "total", "paid", "change"];

/** Edit form state. Amounts stay as typed text until they are saved. */
export interface ItemDraft {
  /** Index in the saved receipt, so the split assignment follows the item. Missing for rows added by hand. */
  source?: number;
  name: string;
  price: string;
  quantity: string;
  isDiscount: boolean;
}

export interface ReceiptDraft {
  storeName: string;
  address: string;
  phone: string;
  /** `YYYY-MM-DD` or empty. */
  date: string;
  /** `HH:mm` or empty. */
  time: string;
  items: ItemDraft[];
  amounts: Record<AmountField, string>;
  paymentMethod: PaymentMethod | "";
}

type EditableReceipt = Pick<ReceiptRecord, "parsed" | "translated" | "split">;

export type EditResult = { ok: true; changes: EditableReceipt } | { ok: false; error: string };

/** Starting point for a receipt that is typed in by hand instead of recognized. */
export function blankReceipt(): ParsedReceipt {
  return { store: { name: "" }, items: [], totals: {}, currency: "JPY", confidence: 0, warnings: [], rawLines: [] };
}

/** Item name to show in Korean: what the user typed, else the translation, else the original. */
export function itemLabel(item: ParsedItem, translated: Record<string, string>): string {
  return item.label ?? translated[item.name] ?? item.name;
}

/** `1,234`, `¥1,234`, `１２３４円` -> 1234. Null when the text is not a whole yen amount. */
export function parseYenInput(text: string): number | null {
  const cleaned = normalizeText(text).replace(/[¥円엔,\s]/g, "");
  return /^-?\d{1,9}$/.test(cleaned) ? Number(cleaned) : null;
}

export function toDraft({ parsed, translated }: Pick<ReceiptRecord, "parsed" | "translated">): ReceiptDraft {
  const { store, purchasedAt, items, totals } = parsed;
  const date = purchasedAt?.slice(0, 10) ?? "";
  return {
    storeName: translated[store.name] ?? store.name,
    address: store.address ?? "",
    phone: store.phone ?? "",
    date: isCalendarDate(date) ? date : "",
    time: purchasedAt?.slice(11, 16) ?? "",
    items: items.map((item, source) => ({
      source,
      name: itemLabel(item, translated),
      price: String(item.isDiscount ? Math.abs(item.price) : item.price),
      quantity: item.quantity === undefined ? "" : String(item.quantity),
      isDiscount: item.isDiscount ?? false,
    })),
    amounts: Object.fromEntries(
      AMOUNT_FIELDS.map((field) => {
        const amount = totals[field];
        return [field, amount === undefined ? "" : String(field === "discount" ? Math.abs(amount) : amount)];
      }),
    ) as Record<AmountField, string>,
    paymentMethod: totals.paymentMethod ?? "",
  };
}

/** Item sum of the rows typed so far; unreadable rows count as 0. */
export function draftItemsTotal(items: ItemDraft[]): number {
  return items.reduce((sum, row) => {
    const price = parseYenInput(row.price) ?? 0;
    return sum + (row.isDiscount ? -Math.abs(price) : price);
  }, 0);
}

function editItem(row: ItemDraft, source: ParsedItem | undefined, shownName: string | undefined): ParsedItem | string {
  const name = row.name.trim();
  if (!name) return "이름이 비어 있는 품목이 있습니다.";
  const amount = parseYenInput(row.price);
  if (amount === null) return `"${name}"의 금액을 숫자로 입력해 주세요.`;
  const quantity = row.quantity.trim() ? parseYenInput(row.quantity) : undefined;
  if (quantity === null || (quantity !== undefined && quantity < 1)) {
    return `"${name}"의 수량은 1 이상의 숫자로 입력해 주세요.`;
  }

  const price = row.isDiscount ? 0 - Math.abs(amount) : amount;
  const item: ParsedItem = { name: source?.name ?? name, price };
  if (source) {
    // The original stays next to the corrected name so the "원문" view keeps working.
    const label = name === shownName ? source.label : name;
    if (label !== undefined) item.label = label;
  }
  if (row.isDiscount) return { ...item, isDiscount: true };

  if (source?.taxRate) item.taxRate = source.taxRate;
  if (quantity !== undefined) {
    item.quantity = quantity;
    const unitPrice =
      source && source.price === price && source.quantity === quantity ? source.unitPrice : price / quantity;
    if (unitPrice !== undefined && Number.isInteger(unitPrice)) item.unitPrice = unitPrice;
  }
  return item;
}

function editTotals({ amounts, paymentMethod }: ReceiptDraft, before: ParsedTotals): ParsedTotals | string {
  const { taxByRate, taxIncluded, itemCount } = before;
  const totals: ParsedTotals = { taxIncluded, itemCount, paymentMethod: paymentMethod || undefined };
  for (const field of AMOUNT_FIELDS) {
    if (!amounts[field].trim()) continue;
    const amount = parseYenInput(amounts[field]);
    if (amount === null) return "합계 항목은 숫자로 입력해 주세요.";
    totals[field] = field === "discount" ? 0 - Math.abs(amount) : amount;
  }
  // The per-rate breakdown only holds while the tax sum it adds up to is unchanged.
  if (totals.tax === before.tax) totals.taxByRate = taxByRate;
  return totals;
}

/** Why the corrected items do not tell what was charged, or null when they do. */
function whyTotalIsUnknown(before: ParsedReceipt, edited: Pick<ParsedReceipt, "items" | "totals">): string | null {
  const { tax, taxIncluded, subtotal, discount = 0 } = edited.totals;
  if (tax && taxIncluded === undefined) return "소비세가 품목 금액에 들어 있는지 알 수 없어";
  const isScan = before.rawLines.length > 0;
  if (!isScan || totalFromItems(before.items, before.totals) === before.totals.total) return null;
  // The amounts that were read never led to the printed total, so the items need another amount that agrees.
  if (taxIncluded === undefined) return "소비세가 따로 붙는지 영수증에서 확인하지 못해";
  if (tax === undefined && !taxIncluded) return before.totals.tax === undefined ? "따로 붙는 소비세를 읽지 못해" : null;
  const sum = edited.items.reduce((acc, item) => acc + item.price, 0);
  if (subtotal !== undefined && sum !== subtotal && sum + discount !== subtotal) return "품목 합계가 소계와 맞지 않아";
  if (tax) return isTaxInRange(edited) ? null : "소비세가 품목 금액의 8~10%와 맞지 않아";
  return subtotal === undefined ? "품목 합계를 견주어 볼 금액이 없어" : null;
}

/**
 * Turn an edited form into the record fields to store. Split assignments are
 * keyed by item index, so they are moved along with their items, and the
 * shares, confidence and warnings are computed again from the corrected data.
 * An empty total is worked out from the items, unless `whyTotalIsUnknown`.
 */
export function applyDraft(receipt: EditableReceipt, draft: ReceiptDraft, memberIds: string[]): EditResult {
  const before = receipt.parsed;
  const shown = toDraft(receipt);

  if (draft.date && !isCalendarDate(draft.date)) return { ok: false, error: "없는 날짜입니다. 날짜를 다시 확인해 주세요." };
  if (draft.time && !draft.date) return { ok: false, error: "시간을 넣으려면 날짜도 입력해 주세요." };
  const purchasedAt = draft.time ? `${draft.date}T${draft.time}:00+09:00` : draft.date || undefined;

  const items: ParsedItem[] = [];
  const assignments: Record<number, string[]> = {};
  for (const [index, row] of draft.items.entries()) {
    const source = row.source === undefined ? undefined : before.items[row.source];
    const item = editItem(row, source, row.source === undefined ? undefined : shown.items[row.source]?.name);
    if (typeof item === "string") return { ok: false, error: item };
    items.push(item);
    const assigned = row.source === undefined ? undefined : receipt.split?.assignments[row.source];
    if (assigned) assignments[index] = assigned;
  }

  const totals = editTotals(draft, before.totals);
  if (typeof totals === "string") return { ok: false, error: totals };
  if (totals.total === undefined && items.length > 0) {
    const total = totalFromItems(items, totals);
    const reason = total === before.totals.total ? null : whyTotalIsUnknown(before, { items, totals });
    if (reason) return { ok: false, error: `${reason} 합계를 계산하지 못했습니다. 합계를 입력해 주세요.` };
    totals.total = total;
  }

  const translated = { ...receipt.translated };
  const storeName = draft.storeName.trim();
  const store = {
    ...before.store,
    address: draft.address.trim() || undefined,
    phone: draft.phone.trim() || undefined,
  };
  if (!storeName || !store.name) store.name = storeName;
  else if (storeName !== shown.storeName) translated[store.name] = storeName;

  const parsed: ParsedReceipt = {
    ...before,
    store,
    purchasedAt,
    items,
    totals,
    ...scoreReceipt(store, purchasedAt, items, totals),
  };
  const split = receipt.split && {
    ...receipt.split,
    assignments,
    shares: computeShares(parsed, receipt.split.mode, assignments, memberIds),
  };
  return { ok: true, changes: { parsed, translated, split } };
}
