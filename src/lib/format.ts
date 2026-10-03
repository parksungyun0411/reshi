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
