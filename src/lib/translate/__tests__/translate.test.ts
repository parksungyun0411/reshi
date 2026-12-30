import { beforeEach, describe, expect, it, vi } from "vitest";
import { GLOSSARY, lookupGlossary } from "../glossary";
import { MockTranslateProvider, UNTRANSLATED_SUFFIX } from "../mock";
import { clearTranslationCache, MAX_CACHED_TEXTS, translateTexts, type TranslateProvider } from "../provider";

describe("glossary", () => {
  it("has at least 60 entries", () => {
    expect(Object.keys(GLOSSARY).length).toBeGreaterThanOrEqual(60);
  });

  it("translates exact hits, including half-width input", () => {
    expect(lookupGlossary("コーラ")).toBe("콜라");
    expect(lookupGlossary("ｵﾆｷﾞﾘ")).toBe("주먹밥");
    expect(lookupGlossary("ﾊﾐｶﾞｷ")).toBe("치약");
    expect(lookupGlossary("値引")).toBe("할인");
  });

  it("translates startsWith hits followed by a size or code", () => {
    expect(lookupGlossary("ﾚｼﾞﾌﾞｸﾛ M")).toBe("비닐봉투 M");
    expect(lookupGlossary("お茶 600ml")).toBe("차 600ml");
    expect(lookupGlossary("コーラ500ml")).toBe("콜라 500ml");
  });

  it("prefers the longest matching term", () => {
    expect(lookupGlossary("生ビール")).toBe("생맥주");
    expect(lookupGlossary("メロンパン 2")).toBe("멜론빵 2");
  });

  it("leaves text with untranslated Japanese remainder to the provider", () => {
    expect(lookupGlossary("サンドイッチ ミックス")).toBeNull();
    expect(lookupGlossary("セブン-イレブン 新宿三丁目店")).toBeNull();
    expect(lookupGlossary("週刊少年ジャンプ")).toBeNull();
  });
});

describe("MockTranslateProvider", () => {
  it("uses the glossary and marks misses", async () => {
    const provider = new MockTranslateProvider();
    expect(await provider.translateBatch(["コーラ", "週刊少年ジャンプ"])).toEqual([
      "콜라",
      `週刊少年ジャンプ ${UNTRANSLATED_SUFFIX}`,
    ]);
  });
});

describe("translateTexts", () => {
  beforeEach(() => clearTranslationCache());

  const fakeProvider = () => {
    const translateBatch = vi.fn(async (texts: string[]) => texts.map((t) => `ko:${t}`));
    return { provider: { translateBatch } satisfies TranslateProvider, translateBatch };
  };

  it("sends only glossary misses to the provider, in one batch", async () => {
    const { provider, translateBatch } = fakeProvider();
    const result = await translateTexts(["コーラ", "週刊少年ジャンプ", "レジ袋 中", "ビニール傘 65cm"], provider);

    expect(translateBatch).toHaveBeenCalledTimes(1);
    expect(translateBatch).toHaveBeenCalledWith(["週刊少年ジャンプ", "レジ袋 中"], "ja", "ko");
    expect(result).toEqual({
      コーラ: "콜라",
      週刊少年ジャンプ: "ko:週刊少年ジャンプ",
      "レジ袋 中": "ko:レジ袋 中",
      "ビニール傘 65cm": "비닐우산 65cm",
    });
  });

  it("does not call the provider when everything is in the glossary", async () => {
    const { provider, translateBatch } = fakeProvider();
    await translateTexts(["コーラ", "おにぎり"], provider);
    expect(translateBatch).not.toHaveBeenCalled();
  });

  it("deduplicates and skips blank texts", async () => {
    const { provider, translateBatch } = fakeProvider();
    const result = await translateTexts(["謎の商品", "謎の商品", "", "  "], provider);
    expect(translateBatch).toHaveBeenCalledWith(["謎の商品"], "ja", "ko");
    expect(Object.keys(result)).toEqual(["謎の商品"]);
  });

  it("caches provider results by text", async () => {
    const { provider, translateBatch } = fakeProvider();
    await translateTexts(["謎の商品"], provider);
    const second = await translateTexts(["謎の商品", "別の商品"], provider);

    expect(translateBatch).toHaveBeenCalledTimes(2);
    expect(translateBatch).toHaveBeenLastCalledWith(["別の商品"], "ja", "ko");
    expect(second["謎の商品"]).toBe("ko:謎の商品");
  });

  it("drops the oldest texts once the cache is full", async () => {
    const { provider, translateBatch } = fakeProvider();
    const texts = Array.from({ length: MAX_CACHED_TEXTS + 1 }, (_, i) => `謎の商品 ${i}`);
    const all = await translateTexts(texts, provider);
    expect(Object.keys(all)).toHaveLength(texts.length);

    await translateTexts([texts[0], texts[1], texts[MAX_CACHED_TEXTS]], provider);
    expect(translateBatch).toHaveBeenLastCalledWith([texts[0]], "ja", "ko");
  });
});
