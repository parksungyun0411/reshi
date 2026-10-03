/**
 * Normalize one OCR line so the rest of the parser only deals with a single
 * spelling: full-width katakana, ASCII digits/latin, `¥` for yen and `-` for
 * negative amounts.
 */
export function normalizeText(input: string): string {
  return (
    input
      // half-width katakana -> full-width, full-width digits/latin/¥/space -> ASCII
      .normalize("NFKC")
      // a backslash right before a digit is a yen sign misread by OCR
      .replace(/\\(?=\s*\d)/g, "¥")
      .replace(/¥\s+(?=-?\d)/g, "¥")
      // minus look-alikes and ▲/△ in front of an amount
      .replace(/[−‐‑–—―▲△]\s*(?=[¥\d])/g, "-")
      // "1 , 234" / "1、234" -> "1,234"
      .replace(/(\d)\s*[,、]\s*(?=\d{3}(?!\d))/g, "$1,")
      .replace(/(\d)\s+(?=円)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Normalized text with every space removed, for keyword matching (`合 計` -> `合計`). */
export function compactText(input: string): string {
  return normalizeText(input).replace(/ /g, "");
}
