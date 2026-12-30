import { createHash, timingSafeEqual } from "node:crypto";

export const ACCESS_CODE_HEADER = "x-access-code";

const WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_LIMIT = 30;
const MAX_TRACKED_IPS = 10_000;

const hits = new Map<string, { count: number; resetAt: number }>();

export function clearRateLimit(): void {
  hits.clear();
}

/** Proxies append the address they saw, so the last entry is the only one the caller cannot choose. */
function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/**
 * Fixed 10-minute window per IP, `ANALYZE_RATE_LIMIT` requests (30 unless it is a number of 1 or more).
 * Returns the seconds to wait when the limit is used up, otherwise null.
 * The counts live in this process only: every serverless instance counts on its own.
 */
export function takeRateLimit(request: Request, now = Date.now()): number | null {
  const configured = Number(process.env.ANALYZE_RATE_LIMIT);
  const limit = configured >= 1 ? configured : DEFAULT_LIMIT;
  const ip = clientIp(request);
  let entry = hits.get(ip);
  if (!entry || entry.resetAt <= now) {
    // Entries sit in the order their window started: drop the ended ones, then the oldest if still full.
    hits.delete(ip);
    for (const [key, { resetAt }] of hits) {
      if (resetAt > now && hits.size < MAX_TRACKED_IPS) break;
      hits.delete(key);
    }
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, entry);
  }
  if (entry.count >= limit) return Math.ceil((entry.resetAt - now) / 1000);
  entry.count += 1;
  return null;
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Open when `ANALYZE_ACCESS_CODE` is not set. The header is URI-encoded because header values must be Latin-1. */
export function hasAccess(request: Request): boolean {
  const code = process.env.ANALYZE_ACCESS_CODE;
  if (!code) return true;
  return timingSafeEqual(
    digest(request.headers.get(ACCESS_CODE_HEADER) ?? ""),
    digest(encodeURIComponent(code)),
  );
}

/** Reads the body, giving up as soon as it passes `maxBytes`. Returns null when it is too large. */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > maxBytes) return null;
    chunks.push(part.value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
