import type { Metadata } from "next";
import { DEFAULT_MOCK_FIXTURE, MOCK_FIXTURE_NAMES } from "@/lib/ocr/mock";
import { getOcrProviderName } from "@/lib/ocr/provider";
import { ScanForm } from "./scan-form";

export const metadata: Metadata = { title: "영수증 스캔 - reshi" };

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const mock = getOcrProviderName() === "mock";

  return (
    <ScanForm
      tripId={id}
      mockFixtures={mock ? MOCK_FIXTURE_NAMES : null}
      defaultFixture={DEFAULT_MOCK_FIXTURE}
    />
  );
}
