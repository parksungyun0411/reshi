import { GoogleVisionOcrProvider } from "./google-vision";
import { MockOcrProvider } from "./mock";
import type { OcrResult } from "./types";

export interface OcrProvider {
  recognize(image: Buffer, mime: string): Promise<OcrResult>;
}

export type OcrProviderName = "mock" | "google";

export function getOcrProviderName(): OcrProviderName {
  return process.env.OCR_PROVIDER === "google" ? "google" : "mock";
}

export function getOcrProvider(options: { mockFixture?: string | null } = {}): OcrProvider {
  if (getOcrProviderName() === "google") {
    const apiKey = process.env.GOOGLE_CLOUD_API_KEY;
    if (!apiKey) {
      throw new Error("OCR_PROVIDER=google 이지만 GOOGLE_CLOUD_API_KEY 가 설정되지 않았습니다.");
    }
    return new GoogleVisionOcrProvider(apiKey);
  }
  return new MockOcrProvider(options.mockFixture);
}
