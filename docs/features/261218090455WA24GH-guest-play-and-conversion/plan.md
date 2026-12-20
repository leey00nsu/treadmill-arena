# Implementation Plan: guest-play-and-conversion

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261218090455WA24GH
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-18
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261218090455WA24GH-guest-play-and-conversion/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 폐기 세션·만료 경계·집계 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 250a248f30d7f4104f44ee8fa343e96ee31a2d534b1dbd06e4ad5cd434a5dc65
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: c9e860f33db4f854bf2a004ae53f1b74b1e5c51b7e5794f3c27d038952fb3ed6
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

Next.js App Router, TypeScript, Better Auth Google, Drizzle와 PostgreSQL 17, 기존 픽셀 UI와 Query 캐시를 유지한다. D001에 전환 경계를 고정한다.

## 아키텍처

### 01 서버와 데이터 (AC-1~8)

- 공개 GET·프리페치는 생성 금지. 같은 출처 POST로 쿠키 왕복과 세션 확인 후 발급한다. 브라우저 잠금과 공유 요청 키, 서버 유일 제약 및 트랜잭션으로 동시 탭·재시도를 직렬화한다. 키만으로 기존 세션을 발급하지 않는다. HttpOnly, SameSite, 운영 Secure, 난수 인증값의 서버 해시 검증과 회전, 보호 요청 Origin 검사, no-store를 적용한다. 로그인·복귀·세션 조회 오류가 있으면 새 발급을 막는다.
- 기존 user에 게스트 식별과 활성·보류·만료 상태를 연결한다. 인증은 기존 session 및 쓰기 시 재검증을 공유한다. Google 설정 부재에도 게스트를 지원한다. 자동 프로필, KST 당일 출석 원장과 10P를 확정한 뒤 활성화한다. 지갑 구제·업적 이벤트와 기존 회원의 수동 수령을 유지한다. 게스트의 관리자·닉네임 변경·순위 공개 설정 및 범용 계정 변경 우회는 서버에서 거부한다.
- Google 연결은 검증된 공급자 sub와 검증 이메일, 일회성 state·PKCE 및 시작 세션에 묶는다. 기존 callback 경로와 일반 로그인은 유지하고 활성 게스트의 우회 로그인을 막는다. 검증 전 세션 발급 금지. 신규는 user와 account를 잠금·고유 제약으로 보호해 같은 ID로 승격하고 게스트 자격을 폐기한다. 중복·이메일 충돌·위조·실패는 롤백한다. 기존 sub는 단기 일회 확인 요청으로 두 잔액만 본인에게 전달한다. 취소·만료 시 유지, 확인 시 세션을 교체하고 별도 브라우저 복귀 자격만 보관한다. 회원 종료 후 자동 복귀하면 이를 회전한다. 계정 간 데이터 이동은 없다.
- 모든 순위 원천과 본인 조회에 회원 조건을 공통 적용한다. SSE와 개인 요청은 전환 전 세션의 재사용을 막는다. 활동 갱신과 90일 만료를 서버에서 판정하고 기존 정리 주기에 만료 자격·확인 요청을 청소한다. 거래·원장 및 비공개 상태는 보전한다. 발급과 외부 검토에는 계정 제한 외에 브라우저 또는 신뢰 가능한 요청 출처별 제한을 둔다. 위조 전달 헤더와 서비스 전체 차단을 피한다.
- 추가형 마이그레이션, 기존 회원 기본값, 쓰기 가드와 로컬 초기화의 허용 목록을 동기화한다. 이전 코드로 복귀 시 게스트를 회원으로 인식할 수 있으므로 전환 중 쓰기를 차단하고 호환 버전만 재가동한다. 원장이나 계정을 삭제해 되돌리지 않는다.

### 02 화면과 제품 문서 (AC-1~9)

첫 안내 확정 또는 완료 후 실제 /arena 진입에서만 시작한다. 중복 호출을 합치고 실패·차단 시 공개 관전과 재시도를 제공한다. GUEST 메뉴, 프로필·랭킹, 최초 성취·구매의 비차단 안내, 연결과 전환 비교·취소·자동 복귀, 공용 기기 경고 및 방침을 통일한다. 탭 간 변경 신호와 복귀 시 재조회로 진행 중 개인 요청·캐시·SSE·알림을 폐기한다. 회원 로그아웃 직후 자동 생성과 보류 잔액 노출을 피한다. 후속 포인트 순위는 문서에만 둔다.

### 03 자동 복귀 및 사용 제한 (AC-5·6·10~12)

- src/features/sign-in과 세션 변경 구독에서 held 확인 후 브라우저 잠금 안에서 재조회하고 prepare-resume → resume을 호출한다. 새 발급과 분리한다. 다른 탭 성공, 복귀 응답 유실 시 세션을 재조회하고 오류 시 관전과 수동 재시도만 허용한다. 회원 정보와 알림부터 지우고 전환된 경우에만 짧은 안내를 표시한다. 인증·개인정보·로그아웃 안내에서 직접 선택 표현을 제거한다.
- scripts/runtime/gateway.ts에서 외부가 보낸 내부 헤더를 제거한다. 직접 접속은 소켓 주소, 운영 프록시는 명시적으로 신뢰하는 직전 피어와 정제된 전달 주소만 허용한다. 주소 정규화, 전달값 누락·위조·구성 오류의 처리와 로컬 루프백 경계를 문서화한다. 제한용 HMAC에 별도 용도 구분을 사용한다. 원문 IP는 기록하지 않는다.
- src/app/api/guest/store.ts에서 멱등 재시도 판정 후 신규만 IP별 잠금과 직전 60분 내 성공 이력으로 판정한다. 브라우저 한도와 같은 트랜잭션 안에서 적용하고 실패는 되돌린다. 429에 실제 해제 시각을 제공한다. 최소 이력만 저장해 만료 후 주기적으로 삭제한다. Drizzle 추가 마이그레이션, 쓰기 가드·정리·초기화를 맞춘다.
- src/entities/marquee/review.server.ts와 호출부에서 서버가 확인한 계정 종류로 계정·브라우저 일 한도를 선택한다. 현행 캐시 우선·호출권 예약·KST와 60초 제한을 유지한다. 제한 시 검토 호출과 원장·주문 쓰기는 없다. 영향받는 PRD·인증·배포·중계 문서를 함께 갱신한다.

## 파일 구조

01은 src/shared/{auth,db,local-dev}, drizzle, scripts/local-reset.ts, src/app/api, src/entities/{rankings,wallet,profile}, 경주 세션·정리와 검토 제한 경로를 다룬다. 02는 src/app/public-shell.tsx, src/features, src/shared/ui와 관련 클라이언트·개인정보 문구를 다룬다. shared는 상위 도메인을 가져오지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 비가역 원장과 이전 인증 폐기를 함께 다룬다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 인증·지갑·공개 범위와 만료 운영을 설명한다. 설치 절차는 유지한다. 사용자가 지정한 Feature 로드맵은 추적 문서로 별도 관리한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/runtime-deployment.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~9의 신규·전환·보류·복귀 및 회원 한정 집계
- **전제조건**: 격리한 PostgreSQL과 쿠키 지원 브라우저, Google은 통제한 인증 응답 사용
- **성공 후 보장**: 당일 출석 한 건, 동일 지갑과 원래 시각의 활동, 다른 회원과 분리
- **중요한 실패 후 보장**: 미확인 전환·중복 정산·이전 쿠키 접근·오류 시 생성 없음
- **의도적으로 지원하지 않는 사례**: 데이터 삭제 후 게스트 복원, 계정 합산, 새 랭킹 부문

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-1~8 | ADD | DB/API | 중복 지급·전환 경합·이전 세션·만료·제한 | tests/guest-db.test.ts에서 직접 SQL로 사용자·세션·원장·대기 거래와 오류 후 불변성 확인 |
| 01 AC-7 | UPDATE | DB | 페이지 밖 게스트 집계 | tests/rankings-db.test.ts에서 전환 전후 네 부문 세 기간 수·순위·내 순위 비교 |
| 01 AC-8 | NONE | 단위 | 초기화 요청 변조 | tests/race-local-dev-reset.test.ts는 요청 검사로 유지하고 새 테이블은 guest-db에서 스키마와 초기화 허용 목록을 대조한다 |
| 02 AC-1~8 | NONE | Chrome | 중복 탭·계정 잔상 | 아래 실제 화면과 서버 결과 비교 |
| 02 AC-9 | NONE | 문서 | 조기 공개 | PRD 및 로드맵 대조 |
| 03 AC-10~12 | UPDATE | DB/API | 복귀 중복·한도 경합·회원에 오적용 | tests/guest-db.test.ts에서 이전 쿠키·동시 세션 수, 두 한도의 경계와 재시도 후 직접 세는 원장·호출 행, 전환 전후·승인 캐시·한국 자정 및 재시도 시각을 비교한다 |
| 03 AC-11 | UPDATE | 단위 | 전달 헤더 위조 | tests/race-deployment.test.ts에 신뢰 피어/임의 전달 주소·누락·동일 IP 표기 고정 사례를 둔다 |

### 의도적으로 제외하는 테스트

운영 데이터, 외부 Google 실계정·유료 AI 호출은 사용하지 않는다. 공급자 교환만 테스트 대역을 쓰고 제품 인증 우회는 두지 않는다.

### 검증 실행

- **구현 중**: 01 pnpm db:generate 후 격리 DB에 pnpm db:migrate 재적용과 의도한 충돌 실패·이력 롤백·재실행 확인. GUEST_TEST_DATABASE_URL, RANKINGS_TEST_DATABASE_URL은 각각 127.0.0.1의 guest_test_<hex>, rankings_test_<hex> 전용 DB. pnpm exec tsx --conditions=react-server --test tests/guest-db.test.ts tests/rankings-db.test.ts 실행. 동시 발급·KST 경계, 전환 중 정산·취소·만료·재사용, 직접 권한 우회, 제한·공개 해제 비교. 02 pnpm typecheck 및 Chrome 확인.
- **태스크 완료 전**: 각각 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, git diff --check
- **Feature 완료 전**: pnpm test:props, pnpm test:wallet, pnpm test:race, pnpm test:betting, docs-audit --enforce
- **수동/UI 검증**: 02에서 격리 DB와 Next 서버, Chrome 390·1440px. 홈 무생성, 소리 선택·경기장 직접 진입·동시 탭·재방문, 10P와 베팅·프로필·상점·응원·순위 안내, 쿠키 차단 재시도, 연결 취소·성공·기존 회원 확인·로그아웃·복귀, 잔상·가로 넘침·키보드와 방침을 확인한다.
- **전체 테스트 필요 여부**: Yes — 인증과 지갑을 여러 기능이 공유한다.

## 관련 문서

[스펙](spec.md) · [결정](decisions.md) · [태스크](tasks.md)

### 검수 반영 검증 세부 기준

- 01 guest-db 및 격리 HTTP 재현으로 이메일만 같은 sub·재전송·타 세션 확인을 거부하고 전환 직전 쿠키의 API 쓰기 거부와 신규/기존 SSE의 개인 이벤트 미수신을 확인한다. 응답·공개 순위·로그에서 인증값 및 이메일을 검색한다.
- 마지막 활동 +90일 직전에는 허용하고 경계부터 청소 전에도 거부한다. 청소 실패와 재실행 후 자격 폐기, 정산·환불·주문 원래 ID와 원장 불변을 SQL로 비교한다.
- rankings-db에서 경계 전후 원시 활동 시각, 9·10건 자격, 첫 페이지 초과 회원과 상위 게스트를 두고 예상 순서와 수를 고정한다. 02에서 동일 게스트 두 탭의 관중 증가 1과 익명 두 연결의 증가 2를 비교한다.
- 초기화 단위 검사는 pnpm exec tsx --test tests/race-local-dev-reset.test.ts로 실행한다. 전체 회귀는 위 8개 featureChecks 및 명시한 두 DB 스위트와 브라우저 검사로 한정한다.


### 추가 작업 검증

03은 별도 guest_test DB에서 위 guest-db 명령과 pnpm exec tsx --test tests/race-deployment.test.ts, pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, git diff --check를 수행한다. 주 에이전트가 마이그레이션 실패·재시도, 8개 회귀 검사, 390·1440px Chrome에서 회원 전환·로그아웃·자동 복귀·버튼 부재와 잔액, 두 탭 및 제한 안내를 확인한다. 실서비스 프록시와 외부 결제성 검토는 로컬 검증과 구분한다.
