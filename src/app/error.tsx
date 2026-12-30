"use client";

/** Every page draws records from IndexedDB, and `useLiveQuery` throws here when they cannot be read. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <h1 className="text-xl font-bold">기록을 불러오지 못했습니다</h1>
      <p className="text-sm text-slate-600">
        브라우저가 저장소 사용을 막고 있거나 기기의 저장 공간이 모자라면 기록을 읽을 수 없습니다.
      </p>
      <button type="button" onClick={reset} className="rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white">
        다시 불러오기
      </button>
    </div>
  );
}
