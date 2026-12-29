import type { ReceiptRecord } from "../db/db";
import { normalizeText } from "../parser/normalize";

export const CATEGORIES = ["food", "grocery", "shopping", "transport", "lodging", "activity", "etc"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  food: "식비",
  grocery: "편의점·마트",
  shopping: "쇼핑",
  transport: "교통",
  lodging: "숙박",
  activity: "관광",
  etc: "기타",
};

/** Matched against the store name only, first hit wins. Station names such as `〇〇駅前店` must not count as transport. */
const STORE_PATTERNS: [Category, RegExp][] = [
  ["grocery", /セブン.?イレブン|ファミリーマート|FamilyMart|ローソン|LAWSON|ミニストップ|セイコーマート|デイリーヤマザキ|NewDays|イオン|AEON|西友|スーパー|マルエツ/i],
  ["shopping", /ドン.?キホーテ|マツモトキヨシ|マツキヨ|ドラッグ|薬局|薬粧|ウエルシア|ココカラファイン|ダイソー|DAISO|ユニクロ|UNIQLO|無印良品|ビックカメラ|ヨドバシ|百貨店|ロフト|書店/i],
  ["lodging", /ホテル|HOTEL|旅館|民宿|ゲストハウス|東横イン/i],
  ["food", /居酒屋|酒場|食堂|レストラン|カフェ|CAFE|珈琲|コーヒー|スターバックス|STARBUCKS|マクドナルド|ラーメン|らーめん|寿司|鮨|すし|焼肉|焼鳥|うどん|そば|蕎麦|カレー|吉野家|すき家|松屋|サイゼリヤ/i],
  ["transport", /^JR|鉄道|旅客|地下鉄|メトロ|タクシー|交通|高速/i],
  ["activity", /美術館|博物館|水族館|動物園|遊園地|神社|展望台/i],
];

export function guessCategory(storeName: string): Category {
  const name = normalizeText(storeName);
  return STORE_PATTERNS.find(([, pattern]) => pattern.test(name))?.[0] ?? "etc";
}

export function categoryOf(receipt: Pick<ReceiptRecord, "category" | "parsed">): Category {
  return receipt.category ?? guessCategory(receipt.parsed.store.name);
}
