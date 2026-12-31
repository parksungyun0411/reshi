export type TaxRate = 8 | 10;

export type PaymentMethod = "cash" | "credit" | "emoney" | "qr";

export interface ParsedItem {
  name: string;
  /** Korean name typed by the user; shown instead of the translation. */
  label?: string;
  price: number;
  quantity?: number;
  unitPrice?: number;
  taxRate?: TaxRate;
  isDiscount?: boolean;
}

export interface ParsedStore {
  name: string;
  address?: string;
  phone?: string;
  invoiceNumber?: string;
}

export interface ParsedTotals {
  subtotal?: number;
  /** Sum of all consumption tax printed on the receipt. */
  tax?: number;
  taxByRate?: Partial<Record<TaxRate, number>>;
  /** true = 内税 (prices already include tax), false = 外税 (tax added on top, even when `tax` was not read). Missing when unknown. */
  taxIncluded?: boolean;
  /** Receipt-level discount printed after the subtotal (negative). */
  discount?: number;
  total?: number;
  paid?: number;
  change?: number;
  paymentMethod?: PaymentMethod;
  itemCount?: number;
}

export interface ParsedReceipt {
  store: ParsedStore;
  /** ISO 8601. Date only when the receipt shows no time, otherwise JST (+09:00). */
  purchasedAt?: string;
  items: ParsedItem[];
  totals: ParsedTotals;
  currency: "JPY";
  confidence: number;
  warnings: string[];
  rawLines: string[];
}
