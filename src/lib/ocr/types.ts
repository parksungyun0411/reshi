export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  bbox: BBox;
}

export interface OcrLine {
  text: string;
  bbox: BBox;
  words: OcrWord[];
}

export interface OcrResult {
  fullText: string;
  lines: OcrLine[];
}
