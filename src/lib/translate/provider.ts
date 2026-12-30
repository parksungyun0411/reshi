import { lookupGlossary } from "./glossary";
import { GoogleTranslateProvider } from "./google";
import { MockTranslateProvider } from "./mock";

export interface TranslateProvider {
  translateBatch(texts: string[], from: "ja", to: "ko"): Promise<string[]>;
}

export type TranslateProviderName = "mock" | "google";

export function getTranslateProviderName(): TranslateProviderName {
  return process.env.TRANSLATE_PROVIDER === "google" ? "google" : "mock";
}

export function getTranslateProvider(): TranslateProvider {
  if (getTranslateProviderName() === "google") {
    const apiKey = process.env.GOOGLE_CLOUD_API_KEY;
    if (!apiKey) {
      throw new Error("TRANSLATE_PROVIDER=google 이지만 GOOGLE_CLOUD_API_KEY 가 설정되지 않았습니다.");
    }
    return new GoogleTranslateProvider(apiKey);
  }
  return new MockTranslateProvider();
}

/** Keeps a long-running server from growing without bound: past this, the oldest entries are dropped. */
export const MAX_CACHED_TEXTS = 5_000;

const cache = new Map<string, string>();

export function clearTranslationCache(): void {
  cache.clear();
}

/**
 * Translate receipt texts ja -> ko. Glossary hits are resolved locally, cached
 * texts are reused, and only the remaining unique strings are sent to the
 * provider in a single batch.
 */
export async function translateTexts(texts: string[], provider: TranslateProvider): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const misses: string[] = [];

  for (const text of new Set(texts)) {
    if (!text.trim()) continue;
    const known = lookupGlossary(text) ?? cache.get(text);
    if (known !== undefined) result[text] = known;
    else misses.push(text);
  }

  if (misses.length > 0) {
    const translated = await provider.translateBatch(misses, "ja", "ko");
    misses.forEach((text, i) => {
      const value = translated[i] ?? text;
      cache.set(text, value);
      result[text] = value;
    });
    for (const oldest of cache.keys()) {
      if (cache.size <= MAX_CACHED_TEXTS) break;
      cache.delete(oldest);
    }
  }
  return result;
}
