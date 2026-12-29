# reshi

[![CI](https://github.com/parksungyun0411/reshi/actions/workflows/ci.yml/badge.svg)](https://github.com/parksungyun0411/reshi/actions/workflows/ci.yml)

일본 여행 중 받은 영수증(レシート)을 휴대폰으로 찍으면 가게 정보와 품목을 한국어로 보여 주고, 같이 간 사람들과 금액을 나눠 주는 PWA입니다.

> 지금까지는 만들어 넣은 샘플 데이터로만 동작을 확인했습니다. 실제 Google API 키와 실제 영수증으로는 돌려 보지 않았고, 인식률도 재지 않았습니다.

## 기능

- 가게 이름, 주소, 전화번호를 읽고 Google 지도 검색 링크를 붙여 줍니다.
- 품목 이름을 한국어로 번역하고 가격, 소비세(8% / 10%), 합계를 정리합니다.
- 잘못 읽은 내용은 직접 고칩니다. 가게, 날짜, 품목, 금액을 바꾸면 검증 경고와 나눠 낼 금액을 다시 계산합니다. 사진 없이 처음부터 입력할 수도 있습니다.
- 영수증마다 결제한 사람과 품목별 참여자를 골라 각자 나눠 낼 금액을 계산합니다.
- 영수증을 여행 단위로 묶어 총 지출과 멤버별 정산(누가 누구에게 얼마)을 보여 줍니다.
- 여행마다 환율을 정해 원화로 환산합니다. 직접 입력하거나 유럽중앙은행 기준 환율을 불러옵니다.
- 카테고리별, 날짜별 지출 통계를 보여 줍니다. 카테고리는 가게 이름으로 추정하고 직접 바꿀 수 있습니다.
- 영수증 목록과 품목 목록을 CSV로 내보냅니다. Excel에서 한글이 깨지지 않게 UTF-8 BOM을 붙입니다.
- 한 번 접속한 뒤에는 오프라인에서도 기록을 보고, 고치고, 직접 입력할 수 있습니다.
- 로그인과 서버 DB가 없습니다. 모든 기록은 브라우저의 IndexedDB에만 저장됩니다.

API 키가 없어도 목(mock) 모드로 전체 흐름을 실행할 수 있습니다.

## 구조

```
휴대폰 브라우저 (PWA)
  /                    여행 목록, 여행 만들기
  /trips/[id]          영수증 목록, 여행 총 지출, 멤버별 정산, 환율, CSV 내보내기
  /trips/[id]/stats    카테고리별, 날짜별 지출
  /trips/[id]/scan     촬영 -> canvas로 긴 변 1600px JPEG(q0.85) 축소 -> 업로드
  /receipts/[id]       가게 카드, 품목(원문/번역), 합계, 신뢰도, 카테고리, 나눠 내기 편집
  /receipts/[id]/edit  인식 결과 수정, 직접 입력
        |                                   ^
        | POST multipart "image"            | { parsed, translated, provider }
        v                                   |
  /api/receipts/analyze  (Node 런타임, 호출 제한, 접근 코드, 형식/8MB 검증)
        |
        +--> OcrProvider.recognize()        mock: fixtures/*.json
        |                                   google: Cloud Vision REST (DOCUMENT_TEXT_DETECTION, ja)
        +--> parseReceipt()                 규칙 기반 순수 함수, 외부 호출 없음
        +--> translateTexts()               용어집 -> 메모리 캐시 -> TranslateProvider (한 번에 배치)
                                            mock: 용어집 + "(미번역)"
                                            google: Cloud Translation v2 REST

  /api/fx?date=        Frankfurter API(유럽중앙은행 기준 환율, 키 없음)로 100엔당 원화 조회

  IndexedDB (Dexie)    trips, receipts  <- 분석 결과는 클라이언트가 저장
  public/sw.js         화면 HTML과 정적 파일 캐시 (오프라인용)
```

```
src/
  app/                      화면과 API 라우트
  lib/
    ocr/                    OcrProvider 인터페이스, Vision 어댑터, 목, fixtures/
    parser/                 normalize -> amount -> keywords -> receipt-parser
    translate/              TranslateProvider 인터페이스, 용어집, Google 어댑터, 목
    split/                  splitEqual, splitByItems, settle
    edit/                   수정 폼 <-> 저장 데이터 변환, 입력 검사
    fx/                     기준 환율 조회
    stats/                  카테고리 추정, 카테고리별/날짜별 합계
    export/                 CSV 생성
    api/                    분석 API 보호: 접근 코드, IP별 호출 제한, 본문 크기 상한
    db/                     Dexie 스키마 (클라이언트 전용)
```

### 영수증 파서

`parseReceipt(ocr)`는 OCR 줄 목록을 받아 다음 순서로 해석합니다.

1. 정규화: 반각 가타카나를 전각으로, 전각 숫자를 ASCII로, `￥` `▲` `△` 등을 한 가지 표기로 통일합니다.
2. 헤더: 첫 품목 줄 위에서 가게 이름(인사말, 날짜, 전화번호, 우편번호 줄 제외), 주소, 전화번호, 登録番号를 찾습니다. 날짜는 `2024年5月3日`, `2024/05/03`, `24-05-03 14:32`, `令和6年5月3日` 형식을 ISO로 바꿉니다.
3. 품목: 줄의 맨 오른쪽 토큰이 금액이면 품목입니다. 이름과 금액이 두 줄로 나뉜 경우, `2点 ×198` 같은 수량 줄, `値引` / `割引` 줄(음수 품목), `※` / `軽` / `*` 경감세율 표시를 처리합니다.
4. 합계: 小計, 消費税(세율별), 合計, お預り, お釣り, 결제 수단을 읽습니다.
5. 검증: 품목 합이 소계/합계와 맞는지(±1엔), 받은 금액 − 거스름돈이 합계와 같은지, 가게 이름과 날짜를 찾았는지로 `confidence`(0~1)를 계산하고, 실패한 항목은 `warnings`에 남깁니다.

엉망인 입력에도 예외를 던지지 않고, 읽은 만큼만 낮은 신뢰도로 돌려줍니다.

### 오프라인

`public/sw.js`는 처음 접속할 때 모든 화면의 HTML과 JS/CSS를 저장합니다. 기록은 IndexedDB에 있고 화면은 브라우저에서 그리므로, `/receipts/[id]` 같은 화면은 자리표시 id로 HTML을 하나만 저장해 두고 꺼낼 때 실제 id를 채웁니다. 그래서 전에 열어 본 적 없는 영수증도 오프라인에서 열립니다. 연결되어 있을 때는 항상 서버의 화면을 먼저 쓰고, 앱을 시작할 때마다 저장본을 새 빌드로 바꿉니다.

서비스 워커는 프로덕션 빌드(`npm run build && npm start`)에서만 등록되고, 브라우저 규칙에 따라 HTTPS 또는 localhost에서만 동작합니다.

## 실행 방법 (목 모드)

Node 22.13 이상의 22.x, 24.x, 또는 26 이상을 쓰세요. Next 16만 보면 20.9 이상이면 되지만, 테스트·린트 도구(vitest 5, ESLint 의존성)가 지원하는 Node 버전 범위가 더 좁습니다.

```bash
npm install
cp .env.example .env.local   # 기본값이 mock 이라 수정할 필요 없음
npm run dev
```

http://localhost:3000 을 열고 여행을 만든 뒤 "영수증 스캔하기"로 들어갑니다. 목 모드에서는 어떤 사진을 올려도 화면에서 고른 샘플 영수증으로 인식되며, "사진 없이 샘플로 테스트" 버튼으로 카메라 없이도 확인할 수 있습니다.

| 샘플 | 내용 |
| --- | --- |
| `seven-eleven` | 편의점, 세금 포함 가격(内税), `※` 경감세율 품목 1개 |
| `family-mart` | 이름과 금액이 두 줄로 나뉜 품목, 세금 별도 가격(外税), 카드 결제 |
| `matsumoto-kiyoshi` | 드럭스토어, 품목 13개, 値引, 수량 줄, 登録番号 |
| `restaurant-izakaya` | 小計 없음, `×2` 수량, 금액 오인식 줄 포함 (경고가 뜨는 예) |
| `donki` | `¥` 접두, 세전 가격 + 세율별 소비세, 반각 가타카나 긴 품목명 |

휴대폰에서 보려면 같은 Wi-Fi에서 `npm run build && npm start -- -H 0.0.0.0`으로 띄우고 `http://<PC IP>:3000`으로 접속합니다. (`npm run dev`는 localhost가 아닌 주소에서 오는 개발용 연결을 막습니다.) 이 주소는 HTTPS가 아니어서 오프라인 저장이 켜지지 않고, 홈 화면에 추가해도 브라우저에 따라 앱 창이 아니라 일반 탭으로 열릴 수 있습니다. 앱으로 설치하고 오프라인으로 쓰려면 HTTPS로 배포해야 합니다.

## 테스트

```bash
npm test        # 단위 테스트와 API 라우트 테스트 (Vitest)
npm run lint
npx tsc --noEmit  # 타입 검사
npm run build
```

push와 PR마다 GitHub Actions(`.github/workflows/ci.yml`)가 같은 검사를 실행합니다. 목 모드와 가짜 응답만 쓰므로 API 키가 필요 없습니다.

테스트는 외부 서비스를 호출하지 않습니다. Google과 환율 API는 가짜 응답으로 바꿔 요청 형식, 응답 해석, 오류 처리를 확인합니다. 파서, 나눠 내기, 수정, 통계, CSV는 순수 함수로, 서비스 워커는 가짜 캐시와 네트워크 위에서 테스트합니다. 화면 컴포넌트의 자동 테스트는 없습니다.

API를 직접 호출할 수도 있습니다.

```bash
curl -X POST http://localhost:3000/api/receipts/analyze \
  -H "x-mock-fixture: donki" \
  -F "image=@receipt.jpg;type=image/jpeg"
```

## Google Cloud API 키 발급

실제 영수증을 인식하려면 Google Cloud API 키가 하나 필요합니다. OCR과 번역이 같은 키를 씁니다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만듭니다.
2. 프로젝트에 결제 계정을 연결합니다. 무료 사용량 안에서만 쓰더라도 결제가 활성화되어 있어야 두 API가 동작합니다.
3. "API 및 서비스 > 라이브러리"에서 **Cloud Vision API**와 **Cloud Translation API**를 사용 설정합니다.
4. "API 및 서비스 > 사용자 인증 정보 > 사용자 인증 정보 만들기 > API 키"로 키를 만듭니다.
5. 만든 키의 "API 제한사항"에서 "키 제한"을 고르고 Cloud Vision API와 Cloud Translation API 두 개만 허용합니다.
6. `.env.local`을 수정하고 서버를 다시 시작합니다.

```bash
OCR_PROVIDER=google
TRANSLATE_PROVIDER=google
GOOGLE_CLOUD_API_KEY=발급받은_키
```

두 값은 따로 바꿀 수 있습니다. 예를 들어 `OCR_PROVIDER=google`, `TRANSLATE_PROVIDER=mock`으로 두면 OCR만 실제로 호출하고 번역은 용어집만 씁니다.

비용 관련 참고:

- Vision API는 매월 처음 1,000 유닛(이미지 1장 = 1유닛)까지 무료입니다. 영수증 1장에 1유닛을 씁니다.
- Translation API는 글자 수로 과금됩니다. 편의점/드럭스토어에서 자주 나오는 품목은 내장 용어집(`src/lib/translate/glossary.ts`)에서 먼저 번역하고 API로 보내지 않으며, 한 번 번역한 문자열은 서버 메모리에 캐시합니다.
- 요금과 무료 구간은 바뀔 수 있으니 [Vision 가격](https://cloud.google.com/vision/pricing)과 [Translation 가격](https://cloud.google.com/translate/pricing)을 확인하고, 결제 예산 알림을 걸어 두는 것을 권장합니다.

키는 서버(API 라우트)에서만 사용하며 브라우저로 전달되지 않습니다. `.env`와 `.env*.local`은 `.gitignore`에 들어 있습니다. 키를 커밋하지 마세요.

## 배포할 때

`/api/receipts/analyze`는 로그인 없이 호출할 수 있어, Google 키를 넣고 그대로 배포하면 주소를 아는 사람이 내 비용으로 쓸 수 있습니다. 배포 환경에는 접근 코드를 꼭 설정하세요.

```bash
ANALYZE_ACCESS_CODE=길고_무작위인_값   # 예: openssl rand -hex 16
ANALYZE_RATE_LIMIT=30                  # IP마다 10분 동안 허용할 횟수, 기본값 30
```

- **접근 코드**: 설정하면 코드가 맞는 요청만 Google까지 갑니다. 스캔 화면은 코드가 필요할 때만 입력란을 보여 주고, 맞는 코드를 그 브라우저의 localStorage에 저장합니다. 비워 두면 누구나 호출할 수 있습니다. API를 직접 부를 때는 `x-access-code` 헤더에 URL 인코딩한 값을 넣습니다.
- **호출 제한**: IP마다 10분에 30번까지 받고, 틀린 코드도 횟수에 넣습니다. 넘으면 429와 `Retry-After`를 돌려줍니다.
- **본문 크기**: 이미지 8MB에 여유 64KB를 더한 크기를 넘으면 끝까지 읽지 않고 413을 돌려줍니다.

이 보호에는 다음 한계가 있습니다.

- 코드는 모두가 함께 쓰는 하나뿐이라, 새어 나가면 값을 바꿔야 하고 사람별로 막을 수 없습니다.
- 횟수는 서버 메모리에만 셉니다. 서버를 다시 시작하면 0부터 세고, 서버리스에서는 인스턴스마다 따로 세므로 실제 허용량이 설정값보다 커질 수 있습니다.
- IP는 `X-Forwarded-For`의 마지막 값을 씁니다. 앞에 프록시 없이 서버를 바로 공개하면 호출하는 쪽이 이 값을 꾸며 제한을 피할 수 있고, 프록시가 여러 겹이면 여러 사람이 한 IP로 묶일 수 있습니다.
- 비용 상한은 아닙니다. Google Cloud에서 두 API의 일일 할당량과 결제 예산 알림을 따로 설정하세요.

환율 API(`/api/fx`)는 키와 비용이 없어 이 보호를 적용하지 않았습니다.

## 알려진 한계

- HEIC 파일은 서버에서 거절합니다. 스캔 화면은 업로드 전에 브라우저에서 JPEG로 다시 인코딩하므로, 브라우저가 열 수 있는 사진이면 문제가 없습니다.
- 줄 묶기는 영수증이 거의 수평이라고 가정합니다. 많이 기울어진 사진은 품목과 금액이 다른 줄로 인식될 수 있습니다.
- Google 프로바이더는 실제 키로 검증하지 않았습니다. Vision과 Translation 연동은 합성 응답으로만 테스트했으므로 실제 영수증의 인식 정확도는 알 수 없습니다. 샘플 영수증 5종도 실제 스캔이 아니라 만들어 넣은 데이터이고, 전화번호와 등록번호는 쓰이지 않는 가짜 번호입니다.
- 파서는 규칙 기반이라 처음 보는 양식에서는 품목을 놓칠 수 있습니다. 이 경우 신뢰도가 낮게 나오고 경고가 표시되며, 수정 화면에서 직접 고쳐야 합니다.
- 오프라인에서는 영수증 인식과 기준 환율 조회가 되지 않습니다. 찍어 둔 사진을 연결된 뒤 자동으로 인식하는 기능도 없어, 그때 다시 올리거나 직접 입력해야 합니다.
- 원화 금액은 여행 하나에 환율 하나를 적용한 참고값입니다. 기준 환율은 영업일에만 나오므로 주말에는 직전 영업일 값이 쓰이고, 실제 환전이나 카드 결제 금액과는 다릅니다.
- 카테고리 추정은 가게 이름에 든 일본어 단어로만 합니다. 모르는 가게와 한글로 직접 입력한 가게는 대부분 "기타"로 나옵니다.
- 정산의 송금 목록은 가장 많이 낼 사람과 가장 많이 받을 사람을 차례로 짝짓는 방식이라, 송금 횟수가 항상 수학적 최소는 아닙니다(최대 인원 수 − 1회).
- 데이터가 기기의 브라우저에만 있으므로 브라우저 데이터를 지우면 함께 사라지고, 기기 간 동기화는 되지 않습니다. CSV는 내보내기만 되고 다시 불러올 수 없습니다.

## AI 도구 사용

이 저장소의 코드와 문서를 작성하고 고치는 데 AI 코딩 도구(Claude Code)를 썼습니다.

## 라이선스

[MIT](LICENSE)
