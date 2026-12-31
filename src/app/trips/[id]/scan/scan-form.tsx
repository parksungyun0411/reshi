"use client";

import Link from "next/link";
import { useState, type ChangeEvent } from "react";
import { Missing } from "@/app/missing";
import { EditForm, focusOnMount } from "@/app/receipts/[id]/edit/edit-form";
import { useRouterWhileHere } from "@/app/use-router-while-here";
import { db, newId, SAVE_FAILED, type ReceiptRecord } from "@/lib/db/db";
import { useRecords } from "@/lib/db/use-records";
import { blankReceipt } from "@/lib/edit/receipt-edit";
import type { ParsedReceipt } from "@/lib/parser/types";

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.85;
const ACCESS_CODE_KEY = "reshi:access-code";

/** The saved code, or null when the browser refuses `localStorage`: the scan works without it. */
function savedAccessCode(): string | null {
  try {
    return localStorage.getItem(ACCESS_CODE_KEY);
  } catch {
    return null;
  }
}

function saveAccessCode(code: string) {
  try {
    localStorage.setItem(ACCESS_CODE_KEY, code);
  } catch {
    // it has to be typed again next time
  }
}

type Status = "idle" | "resizing" | "analyzing" | "saving";

const STATUS_LABEL: Record<Exclude<Status, "idle">, string> = {
  resizing: "사진 크기를 줄이는 중...",
  analyzing: "영수증을 읽고 번역하는 중...",
  saving: "저장하는 중...",
};

interface AnalyzeResponse {
  parsed: ParsedReceipt;
  translated: Record<string, string>;
}

async function canvasToJpeg(canvas: HTMLCanvasElement): Promise<{ blob: Blob; dataUrl: string }> {
  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const blob = await (await fetch(dataUrl)).blob();
  return { blob, dataUrl };
}

/** Downscale to at most 1600px on the long edge and re-encode as JPEG to keep uploads and storage small. */
async function downscale(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이 브라우저에서는 이미지를 처리할 수 없습니다.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await canvasToJpeg(canvas);
  } catch (cause) {
    if (cause instanceof Error && cause.name === "EncodingError") {
      throw new Error("사진을 열 수 없습니다. JPEG 또는 PNG 사진으로 다시 시도해 주세요.");
    }
    throw cause;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Mock mode ignores the image content, so a blank placeholder lets the flow run without a camera. */
function placeholderImage() {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#e2e8f0";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#64748b";
    context.font = "16px sans-serif";
    context.textAlign = "center";
    context.fillText("샘플 영수증", canvas.width / 2, canvas.height / 2);
  }
  return canvasToJpeg(canvas);
}

interface ScanFormProps {
  tripId: string;
  /** Fixture names when the server runs the mock OCR provider, otherwise null. */
  mockFixtures: string[] | null;
  defaultFixture: string;
}

export function ScanForm({ tripId, mockFixtures, defaultFixture }: ScanFormProps) {
  const router = useRouterWhileHere();
  const trip = useRecords(async () => (await db.trips.get(tripId)) ?? null, [tripId]);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [fixture, setFixture] = useState(defaultFixture);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  /** The receipt being typed in, null once it was discarded. */
  const [blank, setBlank] = useState<ReceiptRecord | null>();

  // The controls stay focusable while busy (`disabled` would drop the focus), so the handlers do the blocking.
  const busy = status !== "idle";

  async function analyze(prepare: () => Promise<{ blob: Blob; dataUrl: string }>) {
    if (busy) return;
    setError("");
    try {
      setStatus("resizing");
      const { blob, dataUrl } = await prepare();

      setStatus("analyzing");
      const body = new FormData();
      body.append("image", blob, "receipt.jpg");
      const headers = new Headers();
      if (mockFixtures) headers.set("x-mock-fixture", fixture);
      const accessCode = code || savedAccessCode();
      if (accessCode) headers.set("x-access-code", encodeURIComponent(accessCode));
      const response = await fetch("/api/receipts/analyze", {
        method: "POST",
        body,
        headers,
      }).catch(() => {
        throw new Error("서버에 연결할 수 없습니다. 인터넷 연결을 확인하거나 아래에서 직접 입력해 주세요.");
      });
      if (response.status === 401) {
        setNeedsCode(true);
        throw new Error(
          accessCode
            ? "접근 코드가 맞지 않습니다. 다시 적은 뒤 사진을 골라 주세요."
            : "이 서버는 접근 코드가 필요합니다. 아래에 적은 뒤 사진을 다시 골라 주세요.",
        );
      }
      const json = (await response.json().catch(() => null)) as (AnalyzeResponse & { error?: string }) | null;
      if (!response.ok || !json?.parsed) {
        throw new Error(json?.error ?? `영수증 분석에 실패했습니다. (${response.status})`);
      }

      if (code) saveAccessCode(code);

      setStatus("saving");
      const id = newId();
      await db.receipts
        .add({
          id,
          tripId,
          imageDataUrl: dataUrl,
          parsed: json.parsed,
          translated: json.translated,
          createdAt: Date.now(),
        })
        .catch(() => {
          throw new Error(SAVE_FAILED);
        });
      router.replace(`/receipts/${id}`);
    } catch (cause) {
      setStatus("idle");
      setError(cause instanceof Error ? cause.message : "알 수 없는 오류가 발생했습니다.");
    }
  }

  function enterByHand() {
    if (busy) return;
    setError("");
    setBlank({
      id: newId(),
      tripId,
      imageDataUrl: "",
      parsed: blankReceipt(),
      translated: {},
      createdAt: Date.now(),
    });
    window.scrollTo(0, 0);
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void analyze(() => downscale(file));
  }

  if (trip === undefined) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  // A receipt saved under an unknown trip would not show up in any list.
  if (trip === null) {
    return <Missing>여행을 찾을 수 없습니다.</Missing>;
  }
  if (blank) {
    return <EditForm receipt={blank} memberIds={trip.members.map((m) => m.id)} onDiscard={() => setBlank(null)} />;
  }

  return (
    <div className="space-y-5">
      <div>
        <Link href={`/trips/${tripId}`} className="text-sm text-teal-700">
          ← 여행으로 돌아가기
        </Link>
        <h1 className="mt-2 text-xl font-bold">영수증 스캔</h1>
        <p className="mt-1 text-sm text-slate-500">
          영수증 전체가 화면에 들어오도록, 구겨진 곳을 펴고 밝은 곳에서 찍어 주세요.
        </p>
      </div>

      {mockFixtures && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <p className="font-medium text-amber-900">목(mock) 모드</p>
          <p className="mt-1 text-amber-800">
            API 키 없이 동작 중입니다. 어떤 사진을 올려도 아래에서 고른 샘플 영수증으로 인식됩니다.
          </p>
          <label className="mt-3 block">
            <span className="mb-1 block text-amber-900">샘플 영수증</span>
            <select
              value={fixture}
              onChange={(e) => setFixture(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-base"
            >
              {mockFixtures.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void analyze(placeholderImage)}
            aria-disabled={busy}
            className="mt-3 w-full rounded-lg border border-amber-400 bg-white py-2 font-medium text-amber-900 aria-disabled:opacity-50"
          >
            사진 없이 샘플로 테스트
          </button>
        </div>
      )}

      {/* Phones open the camera right away for `capture`, so picking a saved photo needs its own input. */}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["촬영하기", "environment"],
            ["사진 고르기", undefined],
          ] as const
        ).map(([text, capture]) => (
          <label
            key={text}
            className={`relative rounded-2xl bg-teal-700 py-10 text-center text-lg font-semibold text-white outline-offset-2 outline-teal-700 focus-within:outline-2 ${
              busy ? "pointer-events-none opacity-50" : "cursor-pointer"
            }`}
          >
            {text}
            <input
              type="file"
              accept="image/*"
              capture={capture}
              onClick={(e) => busy && e.preventDefault()}
              onChange={onFileChange}
              aria-disabled={busy}
              className="sr-only"
            />
          </label>
        ))}
      </div>

      {needsCode && (
        <label className="block text-sm">
          <span className="mb-1 block font-medium">접근 코드</span>
          <input
            type="password"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
          />
        </label>
      )}

      {busy && (
        <p role="status" className="rounded-xl bg-slate-100 p-4 text-center text-sm text-slate-700">
          {STATUS_LABEL[status]}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="button"
        ref={blank === null ? focusOnMount : undefined}
        onClick={enterByHand}
        aria-disabled={busy}
        className="w-full rounded-xl border border-slate-300 bg-white py-3 text-sm font-medium text-slate-700 aria-disabled:opacity-50"
      >
        사진 없이 직접 입력
      </button>
    </div>
  );
}
