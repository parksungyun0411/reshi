import { describe, expect, it } from "vitest";
import familyMart from "../../ocr/fixtures/family-mart.json";
import matsumotoKiyoshi from "../../ocr/fixtures/matsumoto-kiyoshi.json";
import izakaya from "../../ocr/fixtures/restaurant-izakaya.json";
import { parseReceipt } from "../../parser/receipt-parser";
import { changeSplit, computeShares } from "../../split/receipt-split";
import {
  applyDraft,
  blankReceipt,
  draftItemsTotal,
  itemLabel,
  parseYenInput,
  saveDraft,
  toDraft,
} from "../receipt-edit";

const members = ["a", "b"];

function familyMartReceipt() {
  const parsed = parseReceipt(familyMart);
  return { parsed, translated: { [parsed.store.name]: "패밀리마트", [parsed.items[0].name]: "첫 품목" } };
}

function changesOf(result: ReturnType<typeof applyDraft>) {
  if (!result.ok) throw new Error(result.error);
  return result.changes;
}

describe("parseYenInput", () => {
  it.each([
    ["1234", 1234],
    ["1,234", 1234],
    ["¥1,234", 1234],
    ["１２３４円", 1234],
    ["500엔", 500],
    ["-100", -100],
    ["0", 0],
  ])("reads %s", (text, expected) => {
    expect(parseYenInput(text)).toBe(expected);
  });

  it.each(["", "abc", "12.5", "1e5", "--3"])("rejects %j", (text) => {
    expect(parseYenInput(text)).toBeNull();
  });
});

describe("applyDraft", () => {
  it("changes nothing when the form is saved untouched", () => {
    const receipt = familyMartReceipt();
    const changes = changesOf(applyDraft(receipt, toDraft(receipt), members));
    expect(changes.parsed).toEqual(receipt.parsed);
    expect(changes.translated).toEqual(receipt.translated);
    expect(changes.split).toBeUndefined();
  });

  it("keeps the original text next to a corrected name", () => {
    const receipt = familyMartReceipt();
    const draft = toDraft(receipt);
    draft.storeName = "패밀리마트 시부야점";
    draft.items[0].name = "참치마요 주먹밥";
    const { parsed, translated } = changesOf(applyDraft(receipt, draft, members));

    expect(parsed.store.name).toBe(receipt.parsed.store.name);
    expect(translated[parsed.store.name]).toBe("패밀리마트 시부야점");
    expect(parsed.items[0].name).toBe(receipt.parsed.items[0].name);
    expect(itemLabel(parsed.items[0], translated)).toBe("참치마요 주먹밥");
    // a later edit that leaves the name alone must not lose the correction
    const again = changesOf(applyDraft({ parsed, translated }, toDraft({ parsed, translated }), members));
    expect(itemLabel(again.parsed.items[0], again.translated)).toBe("참치마요 주먹밥");
  });

  it("clears the warnings once the amounts add up", () => {
    const parsed = parseReceipt(izakaya);
    const receipt = { parsed, translated: {} };
    expect(parsed.warnings.length).toBeGreaterThan(0);
    const draft = toDraft(receipt);
    draft.amounts.total = String(draftItemsTotal(draft.items));
    draft.amounts.tax = "";
    draft.amounts.paid = "";
    draft.amounts.change = "";
    const changes = changesOf(applyDraft(receipt, draft, members));
    expect(changes.parsed.warnings).toEqual([]);
    expect(changes.parsed.confidence).toBeGreaterThan(parsed.confidence);
  });

  it("moves split assignments with their items and recomputes the shares", () => {
    const { parsed, translated } = familyMartReceipt();
    const assignments = { 0: ["a"], 3: ["b"] };
    const split = {
      mode: "items" as const,
      paidBy: "a",
      assignments,
      shares: computeShares(parsed, "items", assignments, members),
    };
    const receipt = { parsed, translated, split };
    const draft = toDraft(receipt);
    draft.items.splice(1, 1);
    draft.amounts.total = "700";
    const changes = changesOf(applyDraft(receipt, draft, members));

    expect(changes.split?.assignments).toEqual({ 0: ["a"], 2: ["b"] });
    expect(changes.split?.paidBy).toBe("a");
    expect(Object.values(changes.split?.shares ?? {}).reduce((x, y) => x + y, 0)).toBe(700);
  });

  it("stores a discount as a negative amount and drops a stale tax breakdown", () => {
    const receipt = familyMartReceipt();
    const draft = toDraft(receipt);
    draft.items.push({ name: "쿠폰", price: "50", quantity: "", isDiscount: true });
    draft.amounts.tax = "1";
    draft.amounts.discount = "30";
    const { parsed } = changesOf(applyDraft(receipt, draft, members));
    expect(parsed.items.at(-1)).toEqual({ name: "쿠폰", price: -50, isDiscount: true });
    expect(parsed.totals.discount).toBe(-30);
    expect(parsed.totals.taxByRate).toBeUndefined();
  });

  it("recomputes the unit price only when it divides evenly", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = toDraft(receipt);
    draft.items = [
      { name: "맥주", price: "600", quantity: "2", isDiscount: false },
      { name: "꼬치", price: "500", quantity: "3", isDiscount: false },
    ];
    const { parsed } = changesOf(applyDraft(receipt, draft, members));
    expect(parsed.items).toEqual([
      { name: "맥주", price: 600, quantity: 2, unitPrice: 300 },
      { name: "꼬치", price: 500, quantity: 3 },
    ]);
  });

  it("builds a receipt typed in by hand", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = {
      ...toDraft(receipt),
      storeName: "이치란",
      date: "2026-05-03",
      time: "19:20",
      items: [{ name: "라멘", price: "1,180", quantity: "", isDiscount: false }],
      paymentMethod: "cash" as const,
    };
    draft.amounts.total = "1180";
    const { parsed, translated } = changesOf(applyDraft(receipt, draft, members));
    expect(parsed.store.name).toBe("이치란");
    expect(parsed.purchasedAt).toBe("2026-05-03T19:20:00+09:00");
    expect(parsed.totals).toMatchObject({ total: 1180, paymentMethod: "cash" });
    expect(parsed.warnings).toEqual([]);
    expect(translated).toEqual({});
  });

  it("asks for an item or a total when a receipt typed in by hand has neither", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = toDraft(receipt);
    expect(applyDraft(receipt, draft, members)).toEqual({ ok: false, error: expect.stringContaining("합계") });
    draft.amounts.total = "500";
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.totals.total).toBe(500);
  });

  it("fills an empty total with the item sum minus the receipt-level discount", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = toDraft(receipt);
    draft.items = [{ name: "맥주", price: "600", quantity: "", isDiscount: false }];
    draft.amounts.discount = "100";
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.totals.total).toBe(500);
  });

  // family-mart: items 763 + 外税 66 = 829, matsumoto-kiyoshi: tax already inside 13,394
  it.each<[string, typeof familyMart, (draft: ReturnType<typeof toDraft>) => void, number, RegExp[]]>([
    ["tax on top", familyMart, () => {}, 829, []],
    ["tax on top, discount", familyMart, (d) => (d.amounts.discount = "100"), 729, []],
    ["tax on top, no tax left", familyMart, (d) => (d.amounts.tax = ""), 763, []],
    ["tax on top, an item removed", familyMart, (d) => d.items.pop(), 556, [/소계/]],
    ["tax on top, a price changed", familyMart, (d) => (d.items[0].price = "100"), 779, [/소계/]],
    ["tax inside the prices", matsumotoKiyoshi, () => {}, 13394, []],
  ])("fills an empty total: %s", (_, fixture, change, total, warnings) => {
    const receipt = { parsed: parseReceipt(fixture), translated: {} };
    const draft = toDraft(receipt);
    draft.amounts.total = "";
    draft.amounts.paid = "";
    draft.amounts.change = "";
    change(draft);
    const { parsed } = changesOf(applyDraft(receipt, draft, members));
    expect(parsed.totals.total).toBe(total);
    expect(parsed.warnings).toEqual(warnings.map((text) => expect.stringMatching(text)));
  });

  it("asks for the total when nobody knows whether the tax is already in the prices", () => {
    const receipt = { parsed: blankReceipt(), translated: {} };
    const draft = toDraft(receipt);
    draft.items = [{ name: "맥주", price: "1000", quantity: "", isDiscount: false }];
    draft.amounts.tax = "100";
    expect(applyDraft(receipt, draft, members)).toMatchObject({ ok: false, error: expect.stringContaining("합계를 입력") });
    draft.amounts.total = "1100";
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.totals.total).toBe(1100);
    Object.assign(draft.amounts, { tax: "0", total: "" });
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.totals.total).toBe(1000);
  });

  it.each<[string, string[], number | "ask"]>([
    ["the total was misread and no tax was read", ["小計 ¥500", "合計 ¥844"], "ask"],
    ["neither a total nor a tax was read", ["小計 ¥500"], "ask"],
    ["the tax on top was not read", ["小計(税抜) ¥500"], "ask"],
    ["half of the tax on top was read", ["小計(税抜) ¥500", "外税 ¥24"], "ask"],
    ["half of the tax was read, and the total disagrees", ["小計(税抜) ¥500", "外税 ¥24", "合計 ¥544"], "ask"],
    ["an item is missing", ["小計(税込) ¥844", "(内消費税等 ¥40)"], "ask"],
    ["the total is the item sum", ["小計 ¥500", "合計 ¥500"], 500],
    ["the total was misread, but not the tax inside", ["小計(税込) ¥500", "(内消費税等 ¥40)", "合計 ¥800"], "ask"],
    ["the total was misread, but not the tax on top", ["小計 ¥500", "外税 ¥44", "合計 ¥844"], "ask"],
  ])("fills the emptied total of a scan only when it can tell: %s", (_, lines, filled) => {
    const texts = ["ローソン", "2024/06/12", "おにぎり ¥300", "ボールペン ¥200", ...lines];
    const bbox = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const parsed = parseReceipt({ fullText: texts.join("\n"), lines: texts.map((text) => ({ text, bbox, words: [] })) });
    const receipt = { parsed, translated: {} };
    const draft = toDraft(receipt);
    draft.amounts.total = "";
    const result = applyDraft(receipt, draft, members);
    if (filled === "ask") expect(result).toMatchObject({ ok: false, error: expect.stringContaining("합계를 입력") });
    else expect(changesOf(result).parsed.totals.total).toBe(filled);
  });

  it("fills the emptied total when deleting the tax on top leads to the one that was read", () => {
    const lines = ["ローソン", "2024/06/12", "お茶 ¥1000", "小計 ¥1000", "外税 ¥100", "免税 -100", "合計 ¥1000"];
    const receipt = {
      parsed: parseReceipt({ fullText: lines.join("\n"), lines: lines.map((text) => ({ text, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 }, words: [] })) }),
      translated: {},
    };
    const draft = toDraft(receipt);
    Object.assign(draft.amounts, { total: "", tax: "" });
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.totals.total).toBe(1000);
    draft.items[0].price = "900";
    expect(applyDraft(receipt, draft, members)).toMatchObject({ ok: false, error: expect.stringContaining("소비세가 비어 있어") });
  });

  it("works out the total of a corrected receipt whose amounts fitted together", () => {
    const receipt = familyMartReceipt();
    const draft = toDraft(receipt);
    draft.amounts.total = "";
    draft.items[0].price = "100";
    const { totals, items } = changesOf(applyDraft(receipt, draft, members)).parsed;
    expect(totals.total).toBe(items.reduce((sum, item) => sum + item.price, 0) + (totals.tax ?? 0));
  });

  it("leaves an empty total empty when there are no items", () => {
    const receipt = { parsed: { ...blankReceipt(), rawLines: ["合計"] }, translated: {} };
    const { parsed } = changesOf(applyDraft(receipt, toDraft(receipt), members));
    expect(parsed.totals.total).toBeUndefined();
    expect(parsed.warnings).toContain("합계 금액을 찾지 못했습니다.");
  });

  it("fills the emptied total once the corrected items lead to the one that was read", () => {
    const receipt = { parsed: parseReceipt(izakaya), translated: {} };
    const draft = toDraft(receipt);
    draft.amounts.total = "";
    expect(applyDraft(receipt, draft, members).ok).toBe(false);
    draft.items.push({ name: "계란말이", price: "680", quantity: "", isDiscount: false });
    expect(changesOf(applyDraft(receipt, draft, members)).parsed).toMatchObject({ totals: { total: 6190 }, warnings: [] });
  });

  it("warns when the typed total leaves out the tax printed on top", () => {
    const receipt = familyMartReceipt();
    const draft = toDraft(receipt);
    draft.amounts.total = "763";
    expect(changesOf(applyDraft(receipt, draft, members)).parsed.warnings).toEqual([expect.stringContaining("소비세")]);
  });

  it("explains what is wrong instead of saving", () => {
    const receipt = familyMartReceipt();
    const withDraft = (edit: (draft: ReturnType<typeof toDraft>) => void) => {
      const draft = toDraft(receipt);
      edit(draft);
      return applyDraft(receipt, draft, members);
    };
    expect(withDraft((d) => (d.items[0].name = " "))).toMatchObject({ ok: false, error: expect.stringContaining("이름") });
    expect(withDraft((d) => (d.items[0].price = "백엔"))).toMatchObject({ ok: false, error: expect.stringContaining("금액") });
    expect(withDraft((d) => (d.items[0].quantity = "0"))).toMatchObject({ ok: false, error: expect.stringContaining("수량") });
    expect(withDraft((d) => (d.amounts.total = "x"))).toMatchObject({ ok: false, error: expect.stringContaining("합계") });
    expect(withDraft((d) => Object.assign(d, { date: "", time: "10:00" }))).toMatchObject({ ok: false, error: expect.stringContaining("날짜") });
    for (const date of ["2024-02-31", "20244-05-03"]) {
      expect(withDraft((d) => (d.date = date))).toMatchObject({ ok: false, error: expect.stringContaining("날짜") });
    }
  });

  it("leaves the date empty when an earlier version stored one that does not exist", () => {
    const receipt = familyMartReceipt();
    receipt.parsed.purchasedAt = "2024-02-31T14:32:00+09:00";
    expect(toDraft(receipt).date).toBe("");
  });
});

describe("saveDraft: the receipt may have changed in another tab", () => {
  it("saves like applyDraft while nobody else touched it", () => {
    const opened = familyMartReceipt();
    const draft = toDraft(opened);
    draft.items.splice(0, 1);
    draft.amounts.total = "500";
    expect(saveDraft(opened, structuredClone(opened), draft, members)).toEqual(applyDraft(opened, draft, members));
  });

  it("keeps the split chosen there meanwhile, moved along with the items", () => {
    const opened = familyMartReceipt();
    const draft = toDraft(opened);
    draft.items.splice(0, 1);
    draft.amounts.total = "500";
    const split = changeSplit(opened, { mode: "items", paidBy: "b", assignments: { 1: ["a"] } }, members);
    const changes = changesOf(saveDraft(opened, { ...opened, split }, draft, members));
    expect(changes.split).toMatchObject({ mode: "items", paidBy: "b", assignments: { 0: ["a"] } });
    expect(changes.split?.shares).toEqual(computeShares(changes.parsed, "items", { 0: ["a"] }, members));
  });

  it.each([
    ["first corrected there", undefined, 1],
    ["corrected there again", 1, 2],
  ])("does not overwrite a receipt that was %s", (_, openedAt, editedAt) => {
    const opened = { ...familyMartReceipt(), editedAt: openedAt };
    const stored = { ...opened, parsed: { ...opened.parsed, items: opened.parsed.items.slice(1) }, editedAt };
    const result = saveDraft(opened, stored, toDraft(opened), members);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("먼저 고쳐") });
  });

  it("says so when it was deleted there", () => {
    const opened = familyMartReceipt();
    const result = saveDraft(opened, undefined, toDraft(opened), members);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("삭제") });
  });
});
