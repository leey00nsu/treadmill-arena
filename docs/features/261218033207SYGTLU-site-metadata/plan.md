# Implementation Plan: site-metadata

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261218033207SYGTLU
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-18
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261218033207SYGTLU-site-metadata/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 경로별 기대값 및 보호 경로 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 61fa24f44611fa831a3156177b0582673adb07ec8ae46c76713c17f3aeea2d06
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: fd278f710dd3ed701ee4fc68fdcc0fc14c2da9e969667a64bbf5a8420aaf952c
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 페이지 | Next.js App Router의 서버 Metadata와 TypeScript | 기존 title 선언을 교체하고 루트에는 공통 아이콘만 둔다. |
| 그래픽 | 기존 arena.svg hero, Galmuri11 Bold, arcade-v2 PNG를 활용한 정적 파일 | 공개 자산만 배포하고 매 요청 렌더링과 외부 연동을 피한다. |

## 아키텍처

- 단일 작업으로 이미지와 실제 링크를 함께 제공한다. src/app의 순수 함수에 공개 경로 5개와 한국어 제목·설명, 이미지 경로·대체 문구를 매핑한다. 승인 보고서의 페이지별 문안을 사용한다. 홈은 Treadmill Arena | 실시간 3D 러닝머신 경주, 다른 제목은 기존 값을 유지한다. 이미지 안의 글자는 모두 “실시간 3D 레이스”다.
- 공개 page에서 generateMetadata를 호출하고 next/server의 connection() 이후 서버 환경을 읽는다. 정적 상점도 빌드 당시 값을 고정하지 않는다. 기존 runtime·쿠키·권한·SSE 처리를 유지한다. 공개 본문 전송 전 메타데이터가 필요한 경우 Next 설정 htmlLimitedBots를 모든 UA에 적용해 head를 보장하고 일반 브라우저와 봇으로 검증한다. 메타데이터를 위해 DB·세션을 조회하지 않는다.
- BETTER_AUTH_URL은 경로·쿼리·해시·인증정보 없는 HTTPS 공개 origin만 허용한다. 운영 localhost·루프백·사설 주소와 잘못된 값은 거부하고 개발에서만 로컬 HTTP를 허용한다. 누락·오류 시 제목/설명은 유지하고 절대 URL이 필요한 필드와 이미지 카드는 생략한다. 요청 Host·Forwarded에 의존하지 않는다. canonical/og:url은 경로만 연결한다. og:type website, siteName Treadmill Arena, ko_KR, Twitter summary_large_image에 동일한 절대 이미지 URL과 alt를 준다. 루트에 공개 카드를 두지 않는다. 비공개 페이지는 robots noindex,nofollow와 고정 제목만 둔다.
- Chrome 로컬 렌더링 등으로 제품 코드의 재생성 스크립트에서 기존 에셋을 합성하고 출력 파일을 저장소에 포함한다. 승인 시안의 검정·주황 광선, 벨트, 로고, 좌우 레이서, 공통 문구의 구도를 유지한다. CI/배포에 브라우저 설치나 생성 단계를 추가하지 않는다. 파비콘은 러버덕으로 16·32px ICO 및 180px Apple PNG를 제공하고 중복 링크를 방지한다.

## 파일 구조

- src/app/layout.tsx, src/app/site-metadata.ts, src/app/page.tsx, src/app/{arena,racers,shop,rankings}/page.tsx, src/app/{me,me/achievements,admin,dev/design,dev/race}/page.tsx, 필요시 next.config.ts
- public/favicon.ico, public/apple-touch-icon.png, public/og/*.png, scripts/ 아래 재생성 스크립트, tests/site-metadata.test.ts
- docs/prd/treadmill-arena-prd.md와 docs/designs/design-system.md에 공개 링크·브랜드 자산 규칙을 기록한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 빌드와 배포 주소가 분리되므로 서버의 공개 원점을 읽는 시점, 누락 시 처리와 공개 이미지 배포 방식을 D001에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 공개 화면과 공유 범위에 대한 요구를 추가한다. 기존 서버 렌더링 구조와 runtime-deployment의 공개 원점, Dockerfile의 public 복사를 재사용한다. 새 필수 설정이나 온보딩 절차 변경, 알려진 README 불일치는 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 러버덕 아이콘 크기와 공유 카드 공통 구도·재생성 규칙 |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~5 공개 5경로, 비공개 5경로, 탭과 SNS 공유 카드.
- **전제조건**: 공개 주소가 있는 실행 환경, 없는 빌드, 기존 공개 에셋.
- **성공 후 보장**: 정확한 head·공개 파일 및 고정된 이미지 내용, 기존 보호 유지.
- **중요한 실패 후 보장**: 주소 오설정 시 가짜 URL이나 사용자 정보를 노출하지 않는다.
- **의도적으로 지원하지 않는 사례**: 실제 SNS 캐시, 동적 개인화 카드, 외부 게시.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·3 | ADD | 파일 검사 | 누락·치수 오류·중복 이미지 | ICO 디렉터리 및 PNG 헤더와 승인 규격, 고유한 다섯 파일 |
| AC-2·3·5 | ADD | 단위 | 잘못된 슬래시·누출·잘못된 원점 | 스펙에서 직접 적은 페이지별 기대 경로와 정상·누락·변조 입력 |
| AC-1~5 | NONE | 비테스트 | 실제 HTML 병합과 권한 회귀 | 아래 프로덕션 스모크와 시각 비교로 확인 |

최초 HTML과 테스트는 구현 상수를 가져오지 않고 아래 독립 기대표에 맞춰 비교한다. 홈의 전체 제목은 Treadmill Arena | 실시간 3D 러닝머신 경주, 나머지는 화면명 뒤에 “ | Treadmill Arena”를 붙인다. alt는 “Treadmill Arena 실시간 3D 레이스 — ” 뒤에 표의 두 레이서 이름을 그대로 붙인다.

| 경로 | 화면명 | 이미지 | alt 뒷부분 | 설명 |
| --- | --- | --- | --- | --- |
| / | 홈 | /og/home.png | 수박, 콜라 캔 | 수박, 콜라 캔, 러버덕까지! 빨라지는 러닝머신 위에서 누가 끝까지 버틸까요? |
| /arena | 경기장 | /og/arena.png | 러버덕, 바나나 | 실시간 3D 경주를 관전하고 무료 포인트로 우승을 예측해 보세요. |
| /racers | 레이서 도감 | /og/racers.png | 미니카, 우유팩 | 레이서의 무게와 접지력, 최근 전적을 비교하고 나만의 우승 후보를 찾아보세요. |
| /shop | 아이템 상점 | /og/shop.png | 콜라 캔, 러버덕 | 픽셀 아바타와 칭호를 모아 관중석에서 나만의 개성을 보여주세요. |
| /rankings | 유저 랭킹 | /og/rankings.png | 바나나, 수박 | 적중률, 최다 연승, 업적, 응원 순위를 이번 주부터 전체 기간까지 확인하세요. |

### 의도적으로 제외하는 테스트

외부 크롤러 호출 및 픽셀 해시 고정은 제외한다. 실제 브라우저와 로컬 HTTP 검사로 렌더링과 접근성을 확인한다.

### 검증 실행

- **구현 중**: pnpm exec tsx --test tests/site-metadata.test.ts 및 재생성 명령 실행. 출력물 7개의 존재·규격·고유성 및 코드 변경 범위를 확인한다.
- **태스크 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth. 주 에이전트는 비밀 없는 로컬 프로덕션 서버에서 공개 원점 두 개와 누락 상태로 같은 빌드를 재시작한다. 공개 경로에 쿼리와 위조 전달 헤더를 붙여 일반·Twitterbot UA별 최초 HTML head에서 제목·설명·canonical·OG·X 중복/절대 주소/대체문구, 호스트 교체, 쿠키 없는 이미지 HTTP 200과 MIME을 검사한다.
- **Feature 완료 전**: pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 및 위 검사. 개인 두 경로의 noindex, 관리자·개발용 두 경로의 익명 404 및 색인 제외, 비공개 카드 미노출 확인. 인증 세션이 없는 환경에서는 대체 검증을 반드시 수행한다. 관리자 및 개인 두 페이지가 세션과 무관한 정적 metadata만 export하는지, 부모와 자식에 개인화된 title·description·OG·X·canonical 생성이 없는지 소스와 빌드 HTML을 대조한다. 관리자 대시보드·내 프로필·내 업적 고정 제목 및 noindex,nofollow, tests/auth.test.ts의 인증된 관리자 허용과 허용 목록 철회 검사로 보완하고 실제 인증 HTTP 미검증은 명시한다.
- **수동/UI 검증**: 브라우저에서 원본 아이콘과 축소 탭, Apple 아이콘, 5종 PNG를 나란히 보고 레이서 조합, 공통 문구, 로고 잘림과 가독성을 승인 시안에 대조한다.
- **전체 테스트 필요 여부**: Yes — 공통 레이아웃에 걸친 변경이므로 저장소 지정 8종과 신규 검사를 모두 실행한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
