import { describe, expect, it } from "vitest";
import { visionToOcrResult, type VisionFullTextAnnotation } from "../google-vision";

function word(text: string, x: number, y: number, w: number, h = 20, breakType?: string) {
  return {
    boundingBox: {
      vertices: [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
    },
    symbols: [...text].map((ch, i, all) => ({
      text: ch,
      property: i === all.length - 1 && breakType ? { detectedBreak: { type: breakType } } : undefined,
    })),
  };
}

describe("visionToOcrResult", () => {
  it("returns an empty result when there is no annotation", () => {
    expect(visionToOcrResult(undefined)).toEqual({ fullText: "", lines: [] });
    expect(visionToOcrResult({ pages: [] })).toEqual({ fullText: "", lines: [] });
  });

  it("merges words from separate blocks that sit on the same row", () => {
    const annotation: VisionFullTextAnnotation = {
      pages: [
        {
          blocks: [
            // left column: item names
            { paragraphs: [{ words: [word("おにぎり", 10, 100, 80), word("お茶", 10, 140, 40)] }] },
            // right column: prices, slightly skewed
            { paragraphs: [{ words: [word("¥138", 300, 104, 50), word("¥150", 300, 143, 50)] }] },
            // header
            { paragraphs: [{ words: [word("セブン", 10, 20, 60), word("-", 70, 20, 10), word("イレブン", 80, 20, 80)] }] },
          ],
        },
      ],
    };
    const result = visionToOcrResult(annotation);
    expect(result.lines.map((l) => l.text)).toEqual(["セブン-イレブン", "おにぎり ¥138", "お茶 ¥150"]);
    expect(result.fullText).toBe("セブン-イレブン\nおにぎり ¥138\nお茶 ¥150");
    expect(result.lines[1].bbox).toEqual({ x0: 10, y0: 100, x1: 350, y1: 124 });
    expect(result.lines[1].words).toHaveLength(2);
  });

  it("keeps a detected space between adjacent words and tolerates missing zero coordinates", () => {
    const first = word("レジ袋", 0, 0, 60, 20, "SPACE");
    first.boundingBox.vertices = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 20 }, { x: 0, y: 20 }].map((v) => ({
      ...(v.x ? { x: v.x } : {}),
      ...(v.y ? { y: v.y } : {}),
    })) as typeof first.boundingBox.vertices;
    const result = visionToOcrResult({
      pages: [{ blocks: [{ paragraphs: [{ words: [first, word("中", 62, 0, 20)] }] }] }],
    });
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].text).toBe("レジ袋 中");
    expect(result.lines[0].bbox.x0).toBe(0);
  });
});
