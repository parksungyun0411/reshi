import { NextResponse } from "next/server";
import { hasAccess, readBody, takeRateLimit } from "@/lib/api/guard";
import { getOcrProvider, getOcrProviderName, type OcrProvider } from "@/lib/ocr/provider";
import { parseReceipt } from "@/lib/parser/receipt-parser";
import {
  getTranslateProvider,
  getTranslateProviderName,
  translateTexts,
  type TranslateProvider,
} from "@/lib/translate/provider";

export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024;
// room for the multipart boundaries and headers around the image
const MAX_BODY_BYTES = MAX_BYTES + 64 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const HEIC_MIME = new Set(["image/heic", "image/heif"]);

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  // counted before the code check so that guessing codes is limited too
  const retryAfter = takeRateLimit(request);
  if (retryAfter !== null) {
    const response = error("요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.", 429);
    response.headers.set("Retry-After", String(retryAfter));
    return response;
  }
  if (!hasAccess(request)) {
    return error("접근 코드가 필요합니다.", 401);
  }

  let form: FormData;
  try {
    const body = await readBody(request, MAX_BODY_BYTES);
    if (!body) return error("이미지는 8MB 이하여야 합니다.", 413);
    form = await new Response(body, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    return error("multipart/form-data 형식으로 image 파일을 보내 주세요.", 400);
  }

  const file = form.get("image");
  if (!(file instanceof File)) {
    return error("image 필드에 영수증 사진이 없습니다.", 400);
  }
  if (HEIC_MIME.has(file.type)) {
    return error(
      "HEIC 형식은 지원하지 않습니다. iPhone 설정 > 카메라 > 포맷에서 '높은 호환성'을 선택하거나 JPEG로 변환해 주세요.",
      415,
    );
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return error("JPEG, PNG, WebP 이미지만 지원합니다.", 415);
  }
  if (file.size === 0) {
    return error("빈 파일입니다.", 400);
  }
  if (file.size > MAX_BYTES) {
    return error("이미지는 8MB 이하여야 합니다.", 413);
  }

  let ocrProvider: OcrProvider;
  let translateProvider: TranslateProvider;
  try {
    ocrProvider = getOcrProvider({ mockFixture: request.headers.get("x-mock-fixture") });
    translateProvider = getTranslateProvider();
  } catch (cause) {
    // misconfiguration (provider set to google without a key), not an upstream failure
    return error(cause instanceof Error ? cause.message : "서버 설정 오류입니다.", 500);
  }

  try {
    const ocr = await ocrProvider.recognize(Buffer.from(await file.arrayBuffer()), file.type);
    const parsed = parseReceipt(ocr);
    let translated: Record<string, string> = {};
    try {
      translated = await translateTexts(
        [parsed.store.name, ...parsed.items.map((item) => item.name)],
        translateProvider,
      );
    } catch (cause) {
      // The photo has been read and paid for by now, so the receipt goes out untranslated.
      console.error("translation failed:", cause);
      parsed.warnings.push("번역하지 못해 원문 그대로 보여 줍니다. 이름은 내용 수정에서 고칠 수 있습니다.");
    }

    return NextResponse.json({
      parsed,
      translated,
      provider: { ocr: getOcrProviderName(), translate: getTranslateProviderName() },
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "영수증 분석 중 알 수 없는 오류가 발생했습니다.";
    return error(message, 502);
  }
}
