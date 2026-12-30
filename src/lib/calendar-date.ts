/** True for a `YYYY-MM-DD` day that exists. `Date` rolls 2024-02-30 over to March, so the text has to survive the round trip. */
export function isCalendarDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}
