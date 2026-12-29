import type { PaymentMethod } from "./parser/types";

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: "현금",
  credit: "신용카드",
  emoney: "전자머니",
  qr: "QR 결제",
};

export function formatYen(amount: number): string {
  const abs = Math.abs(amount).toLocaleString("ja-JP");
  return amount < 0 ? `-¥${abs}` : `¥${abs}`;
}

/** `2024-05-03T14:32:00+09:00` -> `2024.05.03 14:32`. Sliced, not parsed, so the receipt's local time is kept. */
export function formatPurchasedAt(iso: string | undefined): string {
  if (!iso) return "날짜 미확인";
  const date = iso.slice(0, 10).replace(/-/g, ".");
  return iso.length > 10 ? `${date} ${iso.slice(11, 16)}` : date;
}

/** Yen converted with the trip's rate, e.g. `약 7,415원`. */
export function formatKrw(yen: number, krwPer100Jpy: number): string {
  return `약 ${Math.round((yen * krwPer100Jpy) / 100).toLocaleString("ko-KR")}원`;
}
