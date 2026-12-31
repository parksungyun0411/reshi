import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyDraft, toDraft } from "../../edit/receipt-edit";
import { parseReceipt } from "../receipt-parser";
import { EMPTY_TOTAL_HELP } from "../total-check";

const readme = readFileSync("README.md", "utf8");
/** `| lines | warning | emptied total |`, the table that README.md shows for `checkTotal`. */
const rows = readme
  .slice(readme.indexOf("| 품목 아래에서 읽은 줄 |"))
  .split("\n\n")[0]
  .split("\n")
  .slice(2)
  .map((row) => row.split("|").slice(1, -1).map((cell) => cell.trim()));

describe("checkTotal", () => {
  it("has a table in the README with every kind of verdict", () => {
    expect(rows.length).toBeGreaterThan(15);
    const kinds = rows.map(([, warning, filled]) => `${warning.startsWith("없음")} ${filled.endsWith("채움")}`);
    expect(new Set(kinds).size).toBe(4);
  });

  it.each(rows)("%s: %s / %s", (lines, warning, filled) => {
    const texts = ["ローソン", "2024/06/12", "お茶 ¥1000", ...[...lines.matchAll(/`([^`]+)`/g)].map((match) => match[1])];
    const bbox = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const parsed = parseReceipt({ fullText: texts.join("\n"), lines: texts.map((text) => ({ text, bbox, words: [] })) });
    expect(parsed.warnings).toEqual(warning.startsWith("없음") ? [] : [warning]);

    const receipt = { parsed, translated: {} };
    const draft = toDraft(receipt);
    draft.amounts.total = "";
    const result = applyDraft(receipt, draft, []);
    if (result.ok) expect(`${result.changes.parsed.totals.total}엔으로 채움`).toBe(filled);
    else expect(result.error).toBe(`${filled} 합계를 입력해 주세요.`);
  });

  it("is explained with the same words in the README and on the edit screen", () => {
    expect(readme).toContain(EMPTY_TOTAL_HELP);
  });
});
