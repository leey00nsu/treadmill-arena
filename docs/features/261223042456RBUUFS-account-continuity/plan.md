# Implementation Plan: account-continuity

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261223042456RBUUFS
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-23
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261223042456RBUUFS-account-continuity/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 계정 경계와 저장 복구 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: d64150ada63a65539471d6f26755d8b0c1c397e7291e002255a01ccd93f6c2dc
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: c9a5d731ac8e20a17d58f7c088cc3c9b92cf6f898c5ffefec1b943bc017bb946
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| UI | Next.js App Router, React, TanStack Query | 기존 공용 셸과 세션별 조회를 유지 |
| 서버 | Route Handlers, Drizzle, PostgreSQL 17 | 현재 공개 값과 검증 경계를 재사용 |

## 아키텍처

1. AC-1~3. 페이지별 포털은 메뉴 동작과 지갑을 맡되 공용 셸에서 검증된 계정 사진과 세션 범위·만료만 메모리에 유지한다. 페이지 교체 중 포털 공백도 가리고 버튼과 초점 대상은 하나만 둔다. 계정 확인 중 기존 사진은 표시 전용이며 클릭 의도는 같은 세션 검증 성공 시 한 번만 처리한다. 이전 페이지의 언마운트나 늦은 조회로 새 사진을 지우지 않는다.
2. 숨김과 일반 focus/visible은 명시적 계정 무효화와 분리한다. 숨긴 상태에서는 작업을 중지하고 복귀 시 단일 재검증을 실시한다. 검증된 동일 계정의 유효 기간 내에만 표시 상태를 유지한다. 숨김 중 계정 변경은 기존 BroadcastChannel·세션 이벤트와 비밀값 없는 변경 신호로 복귀 전에 폐기한다. 누락되거나 신뢰 불가한 경우에는 민감한 내용과 메뉴를 보호하고 서버 확인 후 노출한다. 만료, 로그아웃, 계정 교체, 인증 오류, BFCache 복원 등 불확실한 경계에서는 강제 무효화를 우선한다. 기존 중계 대기·입장·OAuth 복구를 보존한다.
3. 프로필은 재조회와 초기 로딩을 구분한다. 동일 범위에서는 Dashboard 키, 편집 상태와 스크롤을 유지한다. 서버 확인 전 쓰기를 막고 동일 범위 확인 뒤 잔액·내역·설정을 갱신한다. 요청 세대와 AbortSignal로 이전 응답을 무시하고 실패 시 오류와 재시도를 제공한다. 페이지 전환으로 닫힌 대화상자는 복원하지 않는다.
4. AC-4. 상점 제목 옆 조합 수 요소와 전용 미사용 코드만 제거한다.
5. AC-5~7. 기존 rankings_public 하나로 모든 부문의 SQL 필터, 내 순위, 집계·페이지 버전, 프로필 조회·변경을 통일한다. 기존 기본값 true와 프로필 누락 시 기본 규칙을 사용하되 게스트 제외를 먼저 적용한다. 기존 두 금액 열은 비활성으로 보존하고 마이그레이션하지 않는다. 과거 필드와 혼합 요청을 거부하고 구형 미확정 선택으로 쓰지 않는다. 일반 랭킹 스위치 변경의 응답 유실 시 조회로 확정하며 동시 탭 갱신을 유지한다. 개인 거래와 랭킹 외 응답의 금액 노출을 늘리지 않는다. 안내에 베팅 수익·보유 포인트를 명시하고 개인정보처리방침 및 비공개 안내를 동기화한다. 배포 전 기존 공개 회원의 금액 노출 확대와 구버전에서 과거 개별 선택이 다시 적용되는 롤백 한계를 알린다.

## 파일 구조

- 01: src/app/public-shell.tsx, public-account.tsx, src/features/arena-playback/arena-header.tsx, sign-in/{session-events,auth-entry,account-menu}, player-profile/{use-account-page,use-profile,player-profile}, shared/lib/query 및 각 HeaderAccount 호출부. 공용 세션 검증과 메뉴 수명만 조정한다.
- 02: src/features/collection/catalog-grid.tsx.
- 03: src/shared/rankings.ts, shared/nickname/profile.server.ts, app/api/profile/handler.ts, entities/rankings/store.server.ts, features/{player-profile,rankings}, shared/ui/pixel/privacy-policy.tsx. 테스트 및 공용 문서는 아래 계약에 따른다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001은 개인정보 보호와 화면 유지의 경계, D002는 기존 공개 설정의 재사용과 호환 정책을 정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 랭킹 정책, 인증 개요의 세션·저장 계약과 로컬 도구 공개 절차가 달라진다. 설치·진입 절차와 README의 회원 참여 설명은 유지된다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/local-dev-tools.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 공통 헤더 표시와 단일 공개 스위치 |
| security-privacy | UPDATE | docs:prd/authentication-overview.md | 포커스 복귀와 계정 교체, 단일 공개 계약 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~7의 표시 유지·공개 통합·상점 정리.
- **전제조건**: 로컬 테스트 계정 두 개, 게스트, 격리 PostgreSQL 17과 브라우저 두 탭.
- **성공 후 보장**: 일반 갱신에서 아바타와 입력을 유지하고 단일 공개 값과 조회 결과가 일치한다.
- **중요한 실패 후 보장**: 무효화된 세션 데이터·쓰기와 구형 공개 요청을 차단하며 실패한 저장을 성공으로 표시하지 않는다.
- **의도적으로 지원하지 않는 사례**: 전체 새로고침 중 이전 사진 유지, 구버전 금액별 설정 변경, 게스트 순위 참여.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1~3 tests/race-query-client.test.ts | UPDATE | 단위 | 복귀 신호 경합, 세션 폐기 후 늦은 응답 | 이벤트 순서별 취소 여부와 캐시 조회 결과 |
| AC-1~4 | NONE | 비테스트 | 전환 깜빡임과 편집 소실, 상점 문구 | 아래 임시 브라우저 관찰로 확인 |
| AC-5~7 tests/profile.test.ts, tests/profile-db.test.ts | UPDATE | 단위·통합 | 구형 필드 허용·공개 값 변경 | HTTP 응답과 독립 SQL 조회, 기존 8조합 |
| AC-5~7 tests/rankings-api.test.ts, tests/rankings-db.test.ts | UPDATE | 통합 | 목록·개인 순위·수량에 비공개 회원 반영 | 고정 승패·잔액으로 직접 계산한 기간별 순위와 총원 |

### 의도적으로 제외하는 테스트

- 영구 브라우저 도구 추가, 실서비스 데이터 수정, OAuth 실계정 연결과 구형 열 삭제는 제외한다.

### 검증 실행

- **구현 중**: 01은 pnpm exec tsx --test tests/race-query-client.test.ts와 pnpm test:auth, 02는 pnpm typecheck, 03은 pnpm test:auth 및 DB 검사.
- **태스크 완료 전**: 각 작업에서 git diff --check, pnpm lint, pnpm typecheck와 해당 화면 수동 확인. 03은 각각 별도 loopback PostgreSQL 17에 마이그레이션 후 PROFILE_TEST_DATABASE_URL로 pnpm test:profile:db, RANKINGS_TEST_DATABASE_URL로 pnpm exec tsx --conditions=react-server --test tests/rankings-api.test.ts tests/rankings-db.test.ts. 기존 8조합과 신규·전환·비회원, 기간별 9/10경기와 비공개 전환 검사.
- **Feature 완료 전**: 설정된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 전체 실행. 문서 감사와 변경 보고서에 결과 기록.
- **수동/UI 검증**: 01은 로컬 Chrome에서 회원 사진과 게스트로 7개 경로 왕복·뒤로, 계정 응답 500ms 지연 시 프레임별 사진·버튼 수와 메뉴 클릭 확인. 프로필 입력·스크롤 중 탭 복귀, 다른 탭 잔액 갱신·로그아웃·계정 교체, 만료·401·503·늦은 성공을 주입해 이전 정보와 쓰기 차단·재시도 확인. 02는 390·1280px 상점 탭 개수·필터·미리보기·구매·장착 확인. 03은 두 탭의 스위치·새로고침·응답 유실·기간별 비공개 안내와 방침 확인.
- **전체 테스트 필요 여부**: Yes — 계정 검증은 게임과 지갑에도 영향을 준다.

### 실패 및 격리 판정

- 01. 다른 탭에서 A→B로 바꾸며 변경 방송을 차단하고 재확인을 500ms 지연한다. 변경 신호를 전부 잃은 경우도 세션 쿠키만 교체해 확인한다. 복귀 첫 화면부터 A의 사진·메뉴·이름·내역·잔액 노출 및 쓰기 요청은 0건이어야 한다. 신뢰할 동일 계정 확인이 불가능하면 화면의 배치·입력 상태만 보존하고 민감한 요소는 숨긴다. B 확인 후 A의 늦은 응답을 보내도 B의 화면과 캐시에는 A의 값이 없어야 한다.
- 01. 동일 경로에서 변경 전후 30초 유휴 및 focus·visible 동시 발생의 네트워크 로그를 대조한다. 추가 주기 요청이 없고 같은 복귀의 동일 조회를 공유해야 한다. 전환 후 QueryClient에서 A의 개인 조회를 재사용하지 못하는지 확인하고 localStorage·sessionStorage·IndexedDB·쿠키에 인증값이나 개인 기록이 새로 저장되지 않는지 키와 값의 변화를 비교한다. 증거에는 비밀값을 남기지 않는다.
- 03. 공개 토글 저장을 서버 전달 전에 실패시키면 기존 DB 값과 순위가 유지되어야 한다. 커밋 후 응답만 끊으면 별도 쓰기 없이 새 값으로 복구해야 한다. 각각 별도 SQL 연결, 다시 조회한 스위치, 기간별 순위와 재로그인 후 화면이 일치해야 한다. 두 경우 모두 판정 전에는 성공으로 알리지 않는다.

## 관련 문서

- [스펙](spec.md) · [결정 기록](decisions.md) · [태스크](tasks.md)
