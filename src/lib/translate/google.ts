import { fetchJson } from "../fetch-json";
import type { TranslateProvider } from "./provider";

const ENDPOINT = "https://translation.googleapis.com/language/translate/v2";

interface TranslateResponse {
  data?: { translations?: { translatedText?: string }[] };
  error?: { code?: number; message?: string };
}

export class GoogleTranslateProvider implements TranslateProvider {
  constructor(private readonly apiKey: string) {}

  async translateBatch(texts: string[], from: "ja", to: "ko"): Promise<string[]> {
    if (texts.length === 0) return [];

    const url = `${ENDPOINT}?key=${encodeURIComponent(this.apiKey)}`;
    const { res, body } = await fetchJson<TranslateResponse>("Google Translate", url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: texts, source: from, target: to, format: "text" }),
    });

    if (!res.ok || body?.error) {
      throw new Error(`Google Translate 요청 실패 (${res.status}): ${body?.error?.message ?? res.statusText}`);
    }
    const translations = body?.data?.translations ?? [];
    if (translations.length !== texts.length) {
      throw new Error("Google Translate 응답의 번역 개수가 요청과 다릅니다.");
    }
    return translations.map((t, i) => t.translatedText ?? texts[i]);
  }
}
