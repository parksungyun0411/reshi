/** True for a `YYYY-MM-DD` day that exists. `Date` rolls 2024-02-30 over to March, so the text has to survive the round trip. */
export function isCalendarDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** Why the typed trip dates cannot be saved, or null when they can. Either one may be left empty. */
export function tripDatesError(startDate: string, endDate: string): string | null {
  if ([startDate, endDate].some((date) => date && !isCalendarDate(date))) {
    return "없는 날짜입니다. 날짜를 다시 확인해 주세요.";
  }
  if (startDate && endDate && endDate < startDate) return "종료일이 시작일보다 앞섭니다. 날짜를 다시 확인해 주세요.";
  return null;
}
