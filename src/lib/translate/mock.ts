import { lookupGlossary } from "./glossary";
import type { TranslateProvider } from "./provider";

export const UNTRANSLATED_SUFFIX = "(미번역)";

export class MockTranslateProvider implements TranslateProvider {
  async translateBatch(texts: string[]): Promise<string[]> {
    return texts.map((text) => lookupGlossary(text) ?? `${text} ${UNTRANSLATED_SUFFIX}`);
  }
}
