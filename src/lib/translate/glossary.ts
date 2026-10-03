import { normalizeText } from "../parser/normalize";

/**
 * Common konbini / drugstore receipt vocabulary. Receipts abbreviate product
 * names in katakana, which machine translation handles poorly, and translating
 * them locally also saves API quota. Keys are in `normalizeText()` form.
 */
export const GLOSSARY: Record<string, string> = {
  // drinks
  オチャ: "차",
  お茶: "차",
  リョクチャ: "녹차",
  緑茶: "녹차",
  ムギチャ: "보리차",
  麦茶: "보리차",
  ウーロンチャ: "우롱차",
  コウチャ: "홍차",
  ミズ: "물",
  テンネンスイ: "생수",
  天然水: "생수",
  コーヒー: "커피",
  カフェラテ: "카페라테",
  コーラ: "콜라",
  ギュウニュウ: "우유",
  牛乳: "우유",
  ビール: "맥주",
  生ビール: "생맥주",
  ハイボール: "하이볼",
  チューハイ: "츄하이",
  ニホンシュ: "사케",
  // food
  オニギリ: "주먹밥",
  おにぎり: "주먹밥",
  おむすび: "주먹밥",
  サンドイッチ: "샌드위치",
  ベントウ: "도시락",
  弁当: "도시락",
  カラアゲ: "가라아게",
  唐揚げ: "가라아게",
  ファミチキ: "파미치키",
  ニクマン: "고기찐빵",
  肉まん: "고기찐빵",
  オデン: "어묵탕",
  おでん: "어묵탕",
  パン: "빵",
  メロンパン: "멜론빵",
  カップメン: "컵라면",
  カップヌードル: "컵누들",
  ラーメン: "라멘",
  ヤキソバ: "야키소바",
  サラダ: "샐러드",
  タマゴ: "달걀",
  ヨーグルト: "요구르트",
  プリン: "푸딩",
  アイス: "아이스크림",
  チョコ: "초콜릿",
  チョコレート: "초콜릿",
  ガム: "껌",
  アメ: "사탕",
  ポテトチップス: "감자칩",
  枝豆: "풋콩",
  お通し: "기본 안주(자릿세)",
  焼き鳥盛合せ: "닭꼬치 모둠",
  だし巻き玉子: "일본식 달걀말이",
  // drugstore
  ハミガキ: "치약",
  ハブラシ: "칫솔",
  カゼグスリ: "감기약",
  メグスリ: "안약",
  イグスリ: "위장약",
  ズツウヤク: "두통약",
  シップ: "파스",
  バンソウコウ: "반창고",
  マスク: "마스크",
  ヒヤケドメ: "선크림",
  日焼け止め: "선크림",
  ケショウスイ: "화장수(스킨)",
  化粧水: "화장수(스킨)",
  ニュウエキ: "로션",
  ビヨウエキ: "에센스",
  センガン: "세안제",
  クレンジング: "클렌징",
  シャンプー: "샴푸",
  リンス: "린스",
  ボディソープ: "바디워시",
  リップクリーム: "립밤",
  ハンドクリーム: "핸드크림",
  メンボウ: "면봉",
  ティッシュ: "티슈",
  カイロ: "핫팩",
  // misc
  レジブクロ: "비닐봉투",
  レジ袋: "비닐봉투",
  ポイント: "포인트",
  タバコ: "담배",
  デンチ: "건전지",
  カサ: "우산",
  ビニール傘: "비닐우산",
  値引: "할인",
  割引: "할인",
  クーポン: "쿠폰",
  // chains
  "セブン-イレブン": "세븐일레븐",
  ファミリーマート: "패밀리마트",
  FamilyMart: "패밀리마트",
  ローソン: "로손",
  マツモトキヨシ: "마쓰모토키요시",
  "ドン・キホーテ": "돈키호테",
};

const KEYS_BY_LENGTH = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
const JAPANESE_RE = /[ぁ-んァ-ヶー一-龥]/;

/**
 * Translate from the glossary alone. Returns null when the text has to go to
 * the translation provider.
 *
 * A startsWith hit only counts when what follows the term is a size or code
 * (`レジブクロ M`, `お茶 600ml`); anything still containing Japanese would come
 * out half-translated, so it is left to the provider.
 */
export function lookupGlossary(text: string): string | null {
  const normalized = normalizeText(text);
  const exact = GLOSSARY[normalized];
  if (exact) return exact;

  for (const key of KEYS_BY_LENGTH) {
    if (!normalized.startsWith(key)) continue;
    const rest = normalized.slice(key.length);
    if (JAPANESE_RE.test(rest)) continue;
    return `${GLOSSARY[key]}${/^\s/.test(rest) ? "" : " "}${rest}`.trim();
  }
  return null;
}
