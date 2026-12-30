import { NextResponse } from "next/server";
import { isCalendarDate } from "@/lib/calendar-date";
import { fetchJpyKrwRate } from "@/lib/fx/frankfurter";

/** `GET /api/fx?date=2024-05-03`. Without `date` the latest rate is returned. */
export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? undefined;
  if (date !== undefined && !isCalendarDate(date)) {
    return NextResponse.json({ error: "date 는 YYYY-MM-DD 형식의 실제 날짜여야 합니다." }, { status: 400 });
  }
  try {
    return NextResponse.json(await fetchJpyKrwRate(date));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "환율을 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
