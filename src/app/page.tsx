"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useRouterWhileHere } from "@/app/use-router-while-here";
import { tripDatesError } from "@/lib/calendar-date";
import { db, newId, SAVE_FAILED, type Member } from "@/lib/db/db";
import { useRecords } from "@/lib/db/use-records";

export default function HomePage() {
  const router = useRouterWhileHere();
  const trips = useRecords(() => db.trips.orderBy("createdAt").reverse().toArray(), []);

  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [memberName, setMemberName] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  function addMember() {
    const trimmed = memberName.trim();
    if (!trimmed) return;
    if (members.some((m) => m.name === trimmed)) {
      setError("같은 이름의 멤버가 이미 있습니다.");
      return;
    }
    setMembers([...members, { id: newId(), name: trimmed }]);
    setMemberName("");
    setError("");
  }

  async function createTrip(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError("여행 이름을 입력해 주세요.");
      return;
    }
    if (members.length === 0) {
      setError("멤버를 한 명 이상 추가해 주세요.");
      return;
    }
    const dateError = tripDatesError(startDate, endDate);
    if (dateError) {
      setError(dateError);
      return;
    }
    const id = newId();
    setError("");
    setSaving(true);
    try {
      await db.trips.add({
        id,
        name: name.trim(),
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        members,
        createdAt: Date.now(),
      });
      router.push(`/trips/${id}`);
    } catch {
      setSaving(false);
      setError(SAVE_FAILED);
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <h1 className="mb-3 text-xl font-bold">내 여행</h1>
        {trips === undefined ? (
          <p className="text-sm text-slate-500">불러오는 중...</p>
        ) : trips.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            아직 여행이 없습니다. 아래에서 첫 여행을 만들어 보세요.
          </p>
        ) : (
          <ul className="space-y-2">
            {trips.map((trip) => (
              <li key={trip.id}>
                <Link
                  href={`/trips/${trip.id}`}
                  className="block rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50"
                >
                  <p className="font-semibold">{trip.name}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {[trip.startDate, trip.endDate].filter(Boolean).join(" ~ ") || "날짜 미정"} ·{" "}
                    {trip.members.map((m) => m.name).join(", ")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">새 여행 만들기</h2>
        <form onSubmit={createTrip} className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-slate-600">여행 이름</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 오사카 3박 4일"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <label className="block min-w-36 flex-1 text-sm">
              <span className="mb-1 block text-slate-600">시작일 (선택)</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
              />
            </label>
            <label className="block min-w-36 flex-1 text-sm">
              <span className="mb-1 block text-slate-600">종료일 (선택)</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
              />
            </label>
          </div>

          <div className="text-sm">
            <span className="mb-1 block text-slate-600">멤버</span>
            <div className="flex gap-2">
              <input
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addMember();
                  }
                }}
                placeholder="이름"
                aria-label="멤버 이름"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base"
              />
              <button
                type="button"
                ref={addButton}
                onClick={addMember}
                className="rounded-lg border border-teal-700 px-4 py-2 font-medium text-teal-700"
              >
                추가
              </button>
            </div>
            {members.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {members.map((member) => (
                  <li key={member.id}>
                    <button
                      type="button"
                      onClick={() => {
                        // the pressed button goes away with the member
                        addButton.current?.focus();
                        setMembers(members.filter((m) => m.id !== member.id));
                      }}
                      aria-label={`${member.name} 삭제`}
                      className="rounded-full bg-teal-50 px-3 py-1 text-teal-800"
                    >
                      {member.name} <span aria-hidden>×</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}

          <button
            type="submit"
            aria-disabled={saving} // `disabled` would drop the focus
            className="w-full rounded-xl bg-teal-700 py-3 font-semibold text-white aria-disabled:opacity-50"
          >
            여행 만들기
          </button>
        </form>
      </section>
    </div>
  );
}
