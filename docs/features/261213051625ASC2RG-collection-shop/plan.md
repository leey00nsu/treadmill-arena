# Implementation Plan: collection-shop

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261213051625ASC2RG
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-13
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261213051625ASC2RG-collection-shop/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 거래 중 세션 취소, 무료 권리와 확인창 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 35329643ae6a1bb578c2ec358f7c3935d78717e8fdde916d0b5e54c08e334773
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: cbc9e65e2bd0a14e6b31bb048ea69b8ea4cdc823fc45f23897f3348ce581cf14
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 화면 | Next.js App Router, TypeScript strict, CSS Modules, 공용 픽셀 UI와 SVG | 기존 헤더·설정·프로필과 시안 연결 |
| 거래 | Route Handlers, Better Auth, Drizzle, PostgreSQL 17 | 세션과 지갑의 기존 동시성 계약 활용 |
| 검증 | Node 22.23.2, pnpm 10.34.5, node:test, 별도 PG17, Chrome | 실제 제약과 UI를 독립적으로 확인 |

## 아키텍처

### 01 · 카탈로그와 본인 거래 (AC-1~3·5·6)

- src/entities/collection의 서버 전용 카탈로그는 종류별 영구 ID, 등급, 획득 경로, 가격·기간, 공개 여부와 조건을 갖는다. FR-1·5 목록을 한 번 정의한다. 동일 이름은 허용하고 ID는 고유하다. 미출시 황금 목소리·구단주·평생 스폰서·방송국 사장 4종은 클라이언트 데이터와 공개 응답에서 제외한다. 공개 목록은 21+31종이며, 업적은 3+16종만 조건과 준비 중 상태를 표시한다. 구명조끼는 파산 5회, 파산 전문가는 파산 구제 10회다. 관련 집계와 지급은 구현하지 않는다.
- DB에 계정 FK와 상품 ID 복합키를 가진 소유 테이블, 계정별 아바타와 선택 칭호를 저장할 장착 상태를 추가한다. 기존 행이 없으면 무료 헬멧과 칭호 없음으로 해석한다. 무료 4종은 모든 계정에 파생 권리로 부여한다. 종류·권리·공개 상태를 서버가 확인한다. 장착 시 판매 기한이 지나도 이미 소유하면 허용한다.
- 공개 목록은 서버 페이지에서 필터링해 전달한다. GET /api/collection은 본인의 소유·장착·현재 잔액만 한 시점으로 조회한다. POST는 buy(itemId, expectedPrice), equip(itemId), 칭호 해제를 명시적으로 구분한다. 기존 api/points의 세션, 동일 출처, JSON, X-Wallet-Scope, private no-store 규칙을 지킨다. 첫 GET은 scope와 expiresAt을 제공한다. 요청의 계정·권한·금액 주입과 알 수 없는 필드를 거부한다. 오류는 미인증 401, 출처 403, 잘못된 입력 400, 세션·가격·잔액·권리 충돌 409, 장애 503 등으로 구분한다.
- 모든 쓰기는 계정 지갑 잠금 후 소유와 DB 시각을 확인한다. 이미 소유한 상품의 구매 재전송은 변경 없이 현재 상태를 알려 준다. 판매 중이며 서버 가격이 표시가와 같은 경우에만 changePoints를 사용한다. 상점 전용 거래 유형과 ID를 참조 키로 하며 사용자의 기존 예약액은 유지한다. 차감·원장·소유·해당 종류 장착을 한 트랜잭션에 묶는다. 세션을 커밋 전 다시 잠금 확인하며 삭제·만료 시 롤백한다. 처리 순서와 무관하게 서로 다른 종류의 동시 변경은 양쪽을 보존한다.
- 프로필 조회와 닉네임 저장 응답 모두 공개용 nickname·avatar와 선택 title만 허용한다. 미장착 시 기존 avatar 값 default와 기존 형식 호환을 지킨다. 계정이나 원장은 공개 외형에 섞지 않는다. 인증 안내와 PRD에 상품·가격·획득처·경계·API를 동기화한다.

### 02 · 상점과 보관함 (AC-1~6)

- 공용 헤더의 레이서 다음 상점 링크와 활성 표시, 320px부터 접근 가능한 배치를 구현한다. /shop은 정적 공개 목록으로 먼저 탐색할 수 있다. 비로그인 보호 동작은 기존 로그인 모달만 열고 로그인 후 자동 결제하지 않는다. /me에서 보관함으로 접근하고 프로필 미리보기에 실제 장착 외형을 반영한다. 기존 잔액·내역·닉네임 편집과 계정 메뉴를 유지한다.
- [검토 시안](artifacts/change-report.html)의 픽셀 도안을 로컬 SVG로 옮긴다. HTML 자체나 체험용 잔액을 제품에 포함하지 않는다. 카테고리와 획득처 필터, 등급별 프레임, 칭호 배지와 잠금 메달, 조건·가격·기간·소유·착용 표시, 미리보기와 현재 착용 구분, 구매 확인과 오류 복구를 제공한다. 칭호는 아바타 위에 둔다. 동작 줄이기와 OS 설정, 키보드와 초점 복귀를 지원한다.
- 가격이 바뀌면 목록을 새로 읽고 명시적으로 재확인한다. 잔액 부족과 실패 시 장착을 추측하지 않는다. 응답 유실은 본인 상태 재조회로 복구하고 중복 클릭을 막는다. 세션 변경·만료·다른 탭 로그아웃·뒤로가기 시 개인 상태와 이전 요청을 폐기하고 새로 확인한다. 상점 진입은 SSE 연결이나 출석·구제·베팅·타 창 세션 갱신을 유발하지 않는다.

## 파일 구조

- 01 · src/entities/collection/, src/shared/db/schema.ts와 drizzle/ SQL·메타데이터, src/app/api/collection/, src/app/api/profile/ 및 src/entities/player-profile/의 공개 매핑, package.json과 tests/collection*.test.ts. 필요시 기존 tests/profile*.test.ts의 공개 계약만 보강한다.
- 02 · src/app/shop/, src/features/collection/, src/features/player-profile/, src/features/arena-playback/arena-header.tsx 및 헤더 CSS, 필요 시 src/app/me/와 src/shared/ui/pixel/. 기능 간 조합은 상위 화면에서 하고 서버 전용 목록을 브라우저에서 import하지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에서 영구 ID와 소유·거래의 원자성, D002에서 미리보기와 실제 착용 경계를 결정했다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 기존 PRD의 가격안과 상태 및 수집 데이터 설명을 갱신하고 인증 안내에 개인 API와 공개 외형을 반영한다. 기존 웹·DB 구성, 설치·실행 방법이 유지되고 별도 아키텍처 문서나 README 충돌은 확인되지 않았다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 헤더 링크, 외형·등급·잠금과 반응형 규칙 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 공개 조합, 독립 구매와 자동 장착, 보관함·기본 복귀, 조건 확인.
- **전제조건**: 기존 회원 A, 신규 B, 게스트, 격리 PG17과 테스트 세션.
- **성공 후 보장**: 새 구매에만 한 번 차감하며 반대 종류와 전적을 보존한다.
- **중요한 실패 후 보장**: 가격·기간·잔액 불일치와 세션 취소, DB 실패 시 부분 반영이나 사용자 혼합이 없다.
- **의도적으로 지원하지 않는 사례**: 업적 횟수 집계·지급, 미래 활동 공개, 실제 Google 승인 자동화, 관중석·응원·광고 변경.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·2·5·6 | ADD | 단위 | 동명이품 충돌, 가격과 미출시 보상 노출 | tests/collection.test.ts에서 FR 표의 이름·가격·조건과 독립 기대 목록, 등급별 숫자 및 공개 제외 4종, 판매 종료 경계를 대조 |
| AC-2·3·5·6 | ADD | 통합 | 중복 결제와 소유 없는 차감, 세션 누출 | tests/collection-db.test.ts에서 실제 handler와 두 연결을 실행하고 별도 pg SQL 관찰로 아래 결과 확인 |
| AC-3 | UPDATE | 통합 | 닉네임 저장이 장착을 초기화 | 기존 profile 검사에서 공개 키 제한과 장착된 계정의 저장·조회 대조 |
| AC-1~6 | NONE | 수동 브라우저 | 숨긴 항목 노출·배치와 세션 전환 | 시안 및 실제 HTTP·SQL, 3개 폭의 Chrome 화면 대조. 영구 브라우저 의존성은 추가하지 않음 |

### 의도적으로 제외하는 테스트

- ORM 내부 호출 횟수·CSS 문자열·Google 자체 인증 및 기존 베팅 정산 공식 중복 검사는 제외한다. 위 계획 외 영구 테스트 추가 없음.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 01은 pnpm db:generate의 SQL·스냅샷을 검토한다. loopback 전용 collection_test_<hex>의 포트·DB명·PG17 확인 후 DATABASE_URL·COLLECTION_TEST_DATABASE_URL을 명시한다. 기존 버전의 A와 원장·프로필을 넣고 신규 마이그레이션 후반 객체 충돌을 유발해 db:migrate 실패 전후의 부분 변경 없음과 이력 보존, 충돌 제거 후 재시도·재적용, 빈 DB 최초 적용을 확인한다. 개발자 실제 DB는 변경하지 않는다.
- **태스크 완료 전**: 각 작업에서 pnpm lint, pnpm typecheck, pnpm build. 01은 pnpm test:wallet에 정책 단위를 연결하고 격리 DB에서 pnpm test:collection:db, pnpm test:profile:db와 pnpm test:auth를 실행한다. 500P에서 400P 포인트 재벌 아바타와 100P 동명 칭호 구매 후 0P·원장 두 건·양쪽 장착, 399P에서 400P 거절을 확인한다. 동일 상품 동시 요청 한 건 차감, 다른 종류 동시 성공, 재장착 뒤 이전 구매 재전송 무변경, 서로 다른 상품의 초과 지출 경쟁도 검사한다. 소유 기록에 강제 오류를 내고 잔액·원장·소유·장착 롤백을 SQL로 비교한다. 이전 scope·타 계정·위조 가격·취소된 세션·종료 시각 정각·업적 구매·미보유 장착 거절, 종료 후 보유자 착용을 확인한다. 기존·신규 A/B 모두 초기 헬멧·칭호 없음, 무료 4종 교체와 원장·잔액 불변을 API와 별도 SQL로 확인한다. 구매 도중 소유 쓰기를 DB 잠금 등으로 대기시킨 뒤 다른 연결에서 세션 삭제를 확정하고 진행을 재개해 잔액·원장·장착·소유가 전부 롤백되는지 SQL로 대조한다.
- **Feature 완료 전**: workflow.featureChecks인 pnpm lint, typecheck, build, test:auth, test:props, test:race, test:wallet, test:betting 및 별도 격리 PG별 test:collection:db, test:profile:db, test:wallet:db, test:betting:db와 pnpm exec tsx --test tests/pixel-effects.test.ts, git diff --check, npx lee-spec-kit docs-audit --json --enforce를 실행한다. 별도 DB 검사는 환경 의존으로 수동 실행 결과를 기록한다.
- **수동/UI 검증**: 02에서 테스트 세션과 격리 DB로 1440·390·320px Chrome에서 헤더·게스트 모달·키보드·동작 줄이기·긴 칭호·획득처 필터와 가로 넘침을 확인한다. 21×35 시안과 서비스 21×31을 구분한다. 미출시 4종 비노출, 파산 5회와 파산 구제 10회 구분, 구입 취소·부족·가격 변경·응답 유실, 다른 슬롯을 미리 본 채 구매, 보관함 교체·칭호 해제, 재접속과 닉네임 저장 후 유지, 탭 전환 중 세션 변경·로그아웃과 이전 응답 폐기를 확인한다. 확인창에 잔액·가격·자동 장착 대상과 상시 또는 기한이 보이고 변경된 가격에 다시 동의하기 전까지 원장·잔액·소유·장착이 그대로인지 확인한다. 화면 금액과 실제 거래를 비교한다.
- **전체 테스트 필요 여부**: Yes — 지갑·프로필·공용 헤더 변경의 회귀를 확인한다.

## 관련 문서

- [Spec](spec.md) · [Decisions](decisions.md) · [Tasks](tasks.md)
