# Implementation Plan: player-profile

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113243JM8QGQ
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113243JM8QGQ-player-profile/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 원문 검증과 재시도·경계 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: b2af5bffd2d12c3fb70f620fe404efa1754b4b921337f9ef8543e214b93a1a99
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 9ec99ae63ba337c5e4647d4bf5b4ce66dac12b5f119365a07a14951cabd9478a
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 웹 | Next.js App Router, strict TypeScript, 공용 픽셀 UI와 CSS Modules | 기존 메뉴·설정·로그인 모달과 같은 동작 |
| 데이터 | Better Auth 세션, PostgreSQL 17, Drizzle | 소유자 인증과 동시 변경 직렬화 |
| 검증 | Node 22.23.2, pnpm 10.34.5, node:test와 격리 PG17, Chrome | 기존 검사와 실제 제약·사용 흐름 대조 |

## 아키텍처

### 01 · 계정 경계와 닉네임 (AC-1·2·4~6)

- D001. Google 계정 필드를 바꾸면 인증 정보와 공개 이름이 섞인다. 별도 player_profile 테이블에 user FK를 PK로 두고 표시 이름, nullable changedAt(timestamptz)을 보관한다. 기존·신규 계정 모두 본인 인증 후 첫 조회에서만 행이 없으면 관객# + 무작위 8자리 기본 별칭을 발급한다. #은 직접 입력할 수 없다. 소유자 중복은 기존 행을 읽고 별칭 충돌은 제한적으로 재시도한다. 최초 설정 전에는 changedAt이 null이다. Google 가입과 기존 계정 데이터는 건드리지 않는다.
- D002. 소문자 비교 선조회는 경합에 취약하다. DB에서 ASCII 대문자만 소문자로 치환한 고유 인덱스로 강제한다. 원문은 그대로 표시한다. 계정별 행 잠금 후 DB 시간으로 마지막 성공 + 168시간 이상일 때만 교체한다. 문자열이 완전히 같으면 시간 변경 없이 기존 결과를 돌려준다. 다른 대소문자는 실제 변경이다. 유일성 충돌은 저장을 롤백하고 중복 오류로 변환한다. 지갑·원장·Google 필드를 쓰지 않는다.
- 입력은 정규화나 공백 제거 전 원문 그대로 완성형 한글과 ASCII 영숫자만 2~10자, 공백·제어문자와 추가 필드는 거부한다. 대소문자 무시 예약어(운영자·관리자·운영진·admin·moderator 등) 및 명시적 비속어 목록을 서버에서 검사한다. 금칙어 목록과 일치 방식은 PRD에 기록하고 예시로 검증한다. 전수 자동 분류나 관리자 편집 도구는 제외한다.
- GET/POST /api/profile은 기존 api/points의 pointSession, pointContext, json, jsonBody 방식으로 처리한다. 쿼리는 허용하지 않고 POST는 동일 Origin, 현재 x-wallet-scope, JSON의 nickname 한 필드만 받는다. 소유자는 세션에서만 정한다. 응답은 private, no-store이며 공개 객체에는 nickname과 기본 avatar만 명시적으로 복사한다. 본인용 외피에 scope, expiresAt, 최초 설정 여부, 다음 가능 시각을 둔다. 잘못된 입력 400, 미인증 401, 출처 403, 세션 변경·중복·기간 제한 409와 구분 코드, 장애 503을 반환한다. DB 오류나 다른 계정 정보는 숨긴다. 공개 검색 API는 만들지 않는다.

### 02 · 내 프로필 (AC-1~6)

- 홈·경기장·도감 계정 메뉴에 내 프로필 링크를 추가한다. /me는 기존 헤더와 설정을 유지하고 세 주 메뉴에 거짓 활성 표시를 하지 않는다. Google 정보는 본인 계정 메뉴에만 둔다. 게스트 직접 진입은 기존 로그인 모달을 열고 취소해도 개인 정보를 렌더하지 않는다. 인증 성공은 기존 홈 복귀 정책을 유지한다.
- D003. 별도 집계나 경기장 훅 전체 마운트 대신 GET /api/profile 이후 같은 scope로 GET /api/bets와 /api/wallet을 사용한다. 기존 bet record와 points를 요약에, 두 history 및 커서를 각 탭에 사용한다. 금액 표기·적중률 소수 한 자리·연패 부호·한국 시간과 최근순 10건 이전/다음 기준은 경기장과 같다. 이전 페이지용 커서를 탭별로 관리하고 조회 실패 시 현재 목록과 재시도 동작을 남긴다. SSE·출석·구제·베팅 쓰기는 호출하지 않는다.
- 세션 만료 타이머, arena-session 수신, 페이지 복귀와 포커스에서 개인 내용을 가리고 재검증한다. 요청 취소와 세대 구분으로 지연 응답을 폐기한다. 만료·로그아웃·scope 변경 시 이전 폼과 목록·커서를 지우고 새 세션으로 이전 요청을 재전송하지 않는다. /me 진입으로 타 창에 세션 변경을 발송하지 않는다.
- 데스크톱은 프로필과 전적 두 패널, 하단 내역 탭, 모바일은 한 열이다. 기본 픽셀 아바타와 별칭만 공개 미리보기에 둔다. 저장 전 제한과 한국 시간 기준 다음 가능 일시, 처리 중 중복 방지와 오류·재조회, 입력 라벨과 키보드 초점을 제공한다.

## 파일 구조

- 01 · src/shared/db/schema.ts, drizzle/ 신규 SQL과 meta, src/entities/player-profile/ 정책·표시 변환·서버 저장소, src/app/api/profile/{route,handler}.ts, package.json, tests/profile.test.ts 및 tests/profile-db.test.ts. 기존 auth 테이블과 API 계약을 유지한다.
- 02 · src/app/me/page.tsx, src/features/player-profile/ 화면·상태·스타일, src/features/sign-in/ 계정 메뉴와 로그인 모달, src/features/arena-playback/arena-header.tsx. app에서 기능을 조립하고 공용 표현만 shared/ui/pixel에 둔다. 서버 모듈은 브라우저 번들에서 제외한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 닉네임 규칙·개인 프로필 데이터와 새 라우트를 PRD 및 인증 안내에 기록한다. 기존 웹·DB 배치와 설치·마이그레이션 절차가 유지되며 별도 아키텍처 문서나 README 충돌은 발견하지 않았다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 계정 메뉴 링크와 /me 표시·입력·빈 상태 규칙 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 본인 프로필 표시와 변경, 비공개 전적과 거래별 탐색.
- **전제조건**: 로그인 계정 A·B와 게스트, 격리 PG17, 기존 및 신규 회원, 세션 전환.
- **성공 후 보장**: 공개 키 제한, 동일 이름 단일 소유, 168시간 기준, 원장 불변.
- **중요한 실패 후 보장**: 저장 취소·충돌·만료 후 기존 데이터 보존, 이전 계정 화면 제거. 응답 유실 시 재조회로 확정한다.
- **의도적으로 지원하지 않는 사례**: 타인 프로필 검색·상점·수집·후원·관리 UI 및 실제 Google 승인 자동화.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| ---- | ---- | ---- | ---- | ---- |
| AC-2·4 | ADD | 단위 | 비공개 키 노출과 검증 누락 | tests/profile.test.ts에서 수박·Racer12345 허용, 1·11자, 자모·K1·분해형 가1·기호·줄바꿈·운영자·ADMIN·목록 금칙어 거절, 공개 객체 키 두 개 고정 |
| AC-1·2·4~6 | ADD | 통합 | 경합·무단 변경·시간 오류 | tests/profile-db.test.ts에서 독립 PG 두 연결과 별도 SQL 관찰자로 아래 행·시각·API 결과를 확인 |
| AC-1~6 | NONE | 수동 브라우저 | 계정 잔상·탭 이동 오류·금액 표시 | 고정된 두 사용자 DB 값, 네트워크와 화면 비교. 브라우저 러너를 제품 의존성으로 추가하지 않는다 |

### 의도적으로 제외하는 테스트

- ORM 내부 쿼리 문자열, 컴포넌트 구조 스냅샷, Google 외부 서비스 자체와 기존 정산 공식의 중복 테스트. 위 두 파일 외 영구 테스트 추가 없음.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 01에서 pnpm db:generate로 신규 SQL·스냅샷만 검토한다. 격리 loopback PG17의 profile_test_<hex>에만 DATABASE_URL 및 PROFILE_TEST_DATABASE_URL을 지정하고 대상명·포트·버전을 확인한다. 기존 스키마에 A·B와 기존 전적을 넣고 신규 마이그레이션의 마지막 인덱스 이름을 기존 객체와 고의 충돌시켜 pnpm db:migrate 실패를 확인한다. 부분 테이블과 적용 이력이 남지 않는지 SQL로 대조하고 충돌용 객체만 해제해 재시도·재적용 및 빈 DB 최초 적용을 확인한다. 실제 로컬 DB에는 적용하지 않는다.
- **태스크 완료 전**: 각 작업에서 pnpm lint, pnpm typecheck, pnpm build. 01은 기존 pnpm test:auth에 정책 테스트를 포함하고 pnpm test:profile:db를 추가해 격리 DB에서 실행한다. 인증 fixture를 주입한 실제 handler로 무세션·잘못된 출처·누락/옛 scope·위조 userId·잘못된 입력을 확인한다. A/B 최초 동시 조회의 안정성, Racer/racer 경쟁 200 한 건과 409 한 건, 동일 계정 동시 변경의 단일 성공, 실패·재저장 후 시각 보존, 이름 변경 전후 원장·잔액·Google 값 불변을 SQL로 검증한다. 167:59:59 거부와 정확히 168:00:00 허용은 고정한 시각으로 같은 저장 판정을 실행하고 DB에서는 충분한 여유를 둔 양쪽 경계도 확인한다. 대소문자만 바꾼 Racer → racer도 같은 경계 전 거부와 경계부터 허용, 원문과 변경 시각 갱신을 검증한다. 동시 중복 경쟁에서 실패한 계정의 기존 별칭과 변경 시각을 SQL로 확인한 뒤 다른 이름으로 즉시 재신청해 200과 저장 결과를 대조한다.
- **Feature 완료 전**: workflow.featureChecks의 pnpm lint, typecheck, build, test:auth, test:props, test:race, test:wallet, test:betting 전체와 별도 격리 DB별 pnpm test:profile:db, test:wallet:db, test:betting:db 및 pnpm exec tsx --test tests/pixel-effects.test.ts, git diff --check, npx lee-spec-kit docs-audit --json --enforce. 환경 의존 DB 검사는 별도 기록한다.
- **수동/UI 검증**: 02에서 합성 세션과 격리 PG의 고정 기록으로 Chrome 1440·390·320px에서 세 화면 메뉴, 게스트 직접 진입, 로그인 모달·닫기·키보드와 가로 넘침, 기본 별칭·입력 오류·중복·성공·재접속·다음 가능 시각을 확인한다. 6승 4패 60%, 1연패, 무승부·취소·미정산, 기록 없음과 두 탭 각각 11건의 10+1 ID를 SQL과 대조한다. 요청 실패 후 재시도, 지연된 응답 중 타 창 로그아웃·B 로그인·만료·뒤로가기에서 A 데이터 부재와 쓰기 거부를 본다. 네트워크와 DB로 불필요한 SSE·지급·지갑 변경이 없는지 확인한다.
- **전체 테스트 필요 여부**: Yes — 공용 메뉴·인증·DB 변경에 따른 회귀를 확인한다.

## 관련 문서

- [Spec](./spec.md) · [Decisions](./decisions.md) · [Tasks](./tasks.md)
