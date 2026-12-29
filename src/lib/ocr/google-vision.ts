import { fetchJson } from "../fetch-json";
import type { OcrProvider } from "./provider";
import type { BBox, OcrLine, OcrResult, OcrWord } from "./types";

const ENDPOINT = "https://vision.googleapis.com/v1/images:annotate";

interface VisionVertex {
  x?: number;
  y?: number;
}

interface VisionSymbol {
  text?: string;
  property?: { detectedBreak?: { type?: string } };
}

interface VisionWord {
  boundingBox?: { vertices?: VisionVertex[] };
  symbols?: VisionSymbol[];
}

export interface VisionFullTextAnnotation {
  text?: string;
  pages?: {
    blocks?: {
      paragraphs?: { words?: VisionWord[] }[];
    }[];
  }[];
}

interface VisionResponse {
  responses?: {
    fullTextAnnotation?: VisionFullTextAnnotation;
    error?: { code?: number; message?: string };
  }[];
  error?: { code?: number; message?: string };
}

interface PositionedWord extends OcrWord {
  spaceAfter: boolean;
}

function toBBox(vertices: VisionVertex[] | undefined): BBox | null {
  if (!vertices || vertices.length === 0) return null;
  // Vision omits a coordinate when it is 0.
  const xs = vertices.map((v) => v.x ?? 0);
  const ys = vertices.map((v) => v.y ?? 0);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function collectWords(annotation: VisionFullTextAnnotation): PositionedWord[] {
  const words: PositionedWord[] = [];
  for (const page of annotation.pages ?? []) {
    for (const block of page.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const word of paragraph.words ?? []) {
          const symbols = word.symbols ?? [];
          const text = symbols.map((s) => s.text ?? "").join("");
          const bbox = toBBox(word.boundingBox?.vertices);
          if (!text || !bbox) continue;
          const breakType = symbols[symbols.length - 1]?.property?.detectedBreak?.type;
          words.push({ text, bbox, spaceAfter: breakType === "SPACE" || breakType === "SURE_SPACE" });
        }
      }
    }
  }
  return words;
}

/**
 * Vision groups words by block/paragraph, which splits a receipt row into a
 * left block (item names) and a right block (prices). Rebuild physical rows by
 * clustering words whose vertical centers are within ~60% of the median word
 * height.
 */
export function visionToOcrResult(annotation: VisionFullTextAnnotation | undefined): OcrResult {
  const words = annotation ? collectWords(annotation) : [];
  if (words.length === 0) return { fullText: "", lines: [] };

  const medianHeight = median(words.map((w) => w.bbox.y1 - w.bbox.y0)) || 1;
  const tolerance = medianHeight * 0.6;
  const centerY = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;

  const rows: { words: PositionedWord[]; centerY: number }[] = [];
  for (const word of [...words].sort((a, b) => centerY(a) - centerY(b))) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(centerY(word) - row.centerY) <= tolerance) {
      row.words.push(word);
      row.centerY = row.words.reduce((sum, w) => sum + centerY(w), 0) / row.words.length;
    } else {
      rows.push({ words: [word], centerY: centerY(word) });
    }
  }

  const lines: OcrLine[] = rows.map((row) => {
    const sorted = [...row.words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
    let text = "";
    sorted.forEach((word, i) => {
      const prev = sorted[i - 1];
      if (prev && (prev.spaceAfter || word.bbox.x0 - prev.bbox.x1 > medianHeight * 0.3)) text += " ";
      text += word.text;
    });
    return {
      text,
      bbox: {
        x0: Math.min(...sorted.map((w) => w.bbox.x0)),
        y0: Math.min(...sorted.map((w) => w.bbox.y0)),
        x1: Math.max(...sorted.map((w) => w.bbox.x1)),
        y1: Math.max(...sorted.map((w) => w.bbox.y1)),
      },
      words: sorted.map(({ text: wordText, bbox }) => ({ text: wordText, bbox })),
    };
  });

  return { fullText: lines.map((l) => l.text).join("\n"), lines };
}

export class GoogleVisionOcrProvider implements OcrProvider {
  constructor(private readonly apiKey: string) {}

  async recognize(image: Buffer): Promise<OcrResult> {
    const url = `${ENDPOINT}?key=${encodeURIComponent(this.apiKey)}`;
    const { res, body } = await fetchJson<VisionResponse>("Google Vision", url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [
          {
            image: { content: image.toString("base64") },
            features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
            imageContext: { languageHints: ["ja"] },
          },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Google Vision 요청 실패 (${res.status}): ${body?.error?.message ?? res.statusText}`);
    }
    const response = body?.responses?.[0];
    if (response?.error) {
      throw new Error(`Google Vision 오류: ${response.error.message ?? "알 수 없는 오류"}`);
    }
    const result = visionToOcrResult(response?.fullTextAnnotation);
    if (result.lines.length === 0) {
      throw new Error("이미지에서 글자를 찾지 못했습니다. 영수증이 잘 보이도록 다시 촬영해 주세요.");
    }
    return result;
  }
}
