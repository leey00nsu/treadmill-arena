# Implementation Plan: daily-round-numbers

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261221050232LRWR4W
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-21
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261221050232LRWR4W-daily-round-numbers/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 재시작·계정 경계와 정산 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 523ace034cf1be7988f5d1212c72e33b7d553fbe58769d9e79cb51102142cc6c
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: c860e8f563029591b6936399bfe3756a1b0314536f2ba3e8977aeb0e3465a326
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

기존 PostgreSQL 17·Drizzle과 Next.js, TypeScript, SSE, 픽셀 UI를 유지한다. 단일 경기 식별 계약이 DB·중계·내역까지 연결되므로 한 태스크에서 변경한다.

## 아키텍처

1. AC-1,2,6. races에 한국 날짜 round_date와 양의 daily_round_number를 저장하고 두 열을 유일하게 묶는다. created_at은 경기 시계상의 베팅 개시 시각이다. 기존 행은 서울 날짜별로 round_number 순 row_number를 채운 뒤 필수 제약을 적용한다. 취소·경량화 포함. Drizzle 생성 SQL을 검토해 한 트랜잭션에 적용한다. 기존 UUID와 누적 시퀀스는 불변이다.
2. 신규 INSERT 시 DB 트리거로 날짜별 발급을 직렬화한다. 해당 날짜의 마지막 확정 번호 + 1을 부여한다. 날짜별 트랜잭션 잠금 후 새 조회 또는 동등한 원자 연산을 사용한다. 실패·중복 요청 시 번호를 잃지 않도록 별도 비트랜잭션 시퀀스는 쓰지 않는다. 자정 작업이나 시각 역산을 두지 않는다. 구 실행기의 열 생략 INSERT와 로컬 시계 이동도 처리한다. 기존 경기를 재편성하지 않는다.
3. AC-3,7. 현재 조회와 SSE 스냅샷에 표시 필드를 함께 넣고 홈·경기장·취소·베팅 확인에 사용한다. 대기 상태는 번호가 없다. SSE id, sequence 비교, 중계 복구·오디오·리플레이·정산·커서·개발 자동화는 누적 번호와 raceId를 유지한다. 이전 클라이언트가 읽는 기존 필드를 바꾸지 않는다. 구형 미확인 티켓은 현재 경기로 둔갑하지 않게 식별하고 중복 전송하지 않는다.
4. AC-4. 공용 포맷으로 MM.DD #N을 표시하고 한국 시각 기준 타 연도는 YYYY.MM.DD #N을 사용한다. 경기장과 프로필 베팅 내역은 경기 행을 사용한다. 포인트 내역은 BET는 본인 bet_receipts.request_id, PAYOUT·REFUND는 본인 bets.id로 원장 reference_id를 연결한다. 없는 연결은 생략하며 기존 시각, 설명, 금액, 페이지 크기, 계정 경계를 유지한다. 원장은 수정하지 않는다.
5. AC-5. 관리자 현황·기록은 전체 연도와 번호를 표시한다. 서버 로그 라운드 검색에는 daily_round_number를 쓰고 기존 발생 시각 기간 필터와 교차한다. 자정 뒤 발생한 기록도 소속 경기 날짜는 유지한다. 권한 검사를 그대로 유지한다.

## 파일 구조

- src/shared/db/schema.ts, drizzle/ 신규 SQL·meta, 공용 표시 타입과 포맷
- src/features/race-lifecycle, arena-playback, player-profile, admin, 관련 src/entities/{admin,betting,wallet}, API와 공유 DTO, 필요한 로컬 도구 연동
- 아래 계약의 테스트 및 문서. 배포·세션·거래 정책은 유지한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에 일일 표시와 영속 순서 분리, 기존 자료 이전 근거를 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 자정 경계와 일일 표기, 중계 계약·기존 기록 이전과 로컬 시계의 검색 방법을 동기화한다. 개발 시작 절차는 유지한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/local-dev-tools.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 현재·이력·관리자 날짜별 표기와 좁은 화면 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~7 일일 발급, 표시·검색, 데이터 보존과 순서
- **전제조건**: 격리된 loopback PostgreSQL 17, UTC 저장 시각 및 KST 경계, 기존 실행기의 열 생략
- **성공 후 보장**: 같은 경기 날짜와 일일 번호가 모든 사용자 경로에서 같고 누적 순서는 유지된다.
- **중요한 실패 후 보장**: 편성 실패와 이전 실패가 기존 번호·거래·이력에 영향을 주지 않는다.
- **의도적으로 지원하지 않는 사례**: 관리자가 임의로 날짜·순서를 수정하는 기능, 저장된 거래 설명 재작성

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1,2,6 tests/daily-round-db.test.ts | ADD | DB 통합 | 날짜 오차·중복·빈 번호 | 14:59:59.999Z와 15:00Z의 번호 1→1, 취소 후 2, 별도 연결 동시 편성과 롤백 뒤 연속성, 재접속·빈 날 첫 편성 |
| AC-3,7 tests/race-lifecycle.test.ts, tests/race-arena-sync.test.ts | UPDATE | 단위 | 683→1을 과거로 오인 | WAITING, 취소 및 공개 스냅샷, 누적 2548→2549 수용과 뒤늦은 이전 상태 무시 |
| AC-4 tests/betting-db.test.ts, tests/wallet-db.test.ts | UPDATE | DB 통합 | 동일 번호 내역 누락·거래 오연결 | 다른 날의 1번 두 건과 자정 후 지급·환불의 원래 날짜, 비경기 항목, 원래 순서 및 금액 |
| AC-5 tests/admin-db.test.ts | UPDATE | DB 통합 | 같은 일일 번호 검색 누락 | 서로 다른 날짜의 1번 로그, 발생일 필터 교차와 비경기 로그 제외 |
| AC-3,4 tests/daily-round.test.ts | ADD | 단위 | 타 연도·시간대·티켓 혼동 | 12.31과 01.01의 고정 포맷 및 미확인 티켓 식별 |
| AC-1~7 화면·기존 스키마 이전 | NONE | 비테스트 | 부분 이전, 잘림 | 아래 수동 검증으로 확인 |

위 외 기존 테스트는 타입 호환용 fixture 및 변경된 응답의 기대값만 맞춘다. 새 영구 테스트 파일은 명시한 두 경로로 한정한다.

### 의도적으로 제외하는 테스트

외부 인증과 실서비스 배포는 변경하지 않는다. 실제 운영 DB에 쓰지 않는다.

### 검증 실행

- **구현 중**: pnpm db:generate 후 새 전용 DB별 pnpm db:migrate. 주 에이전트가 0030 이력 31건 DB에 두 날짜의 경기·거래를 넣고 새 마이그레이션 중간 충돌을 유도한다. 실패 시 부분 열·이력·기존 값 불변, 충돌 해소 후 두 번 적용하면 이력 32와 날짜별 1·2·1, 원래 id·누적 번호·거래 불변을 확인한다.
- **태스크 완료 전**: 각 격리 DB에서 DATABASE_URL과 해당 *_TEST_DATABASE_URL을 맞춰 pnpm exec tsx --conditions=react-server --test tests/daily-round-db.test.ts, tests/admin-db.test.ts, tests/retention-db.test.ts를 각각 실행한다. pnpm test:betting:db, pnpm test:wallet:db, pnpm exec tsx --test tests/daily-round.test.ts, git diff --check. pnpm lint → pnpm typecheck → pnpm build는 DB 설정 없이 실행한다.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting. 동일 코드 검사는 재사용한다.
- **수동/UI 검증**: 주 에이전트가 격리 서버와 테스트 세션으로 1360px·390px에서 홈·경기장 현재 번호, 자정 전후 내역 및 관리자 번호 검색을 확인하고 비교 보고서에 남긴다.
- **전체 테스트 필요 여부**: No — 위 공통 검사와 영향받는 DB·중계·브라우저 검사로 제한한다.

## 관련 문서

[Spec](spec.md) · [Decisions](decisions.md)

### 검수 반영 확인 절차

- AC-6 daily-round-db에서 동일 UUID 중복 시도 후 원래 날짜·번호 한 행, 다음 번호는 정확히 +1임을 확인한다. 보존 작업 후에도 기존 쌍과 다음 번호가 같아야 한다. 실제 경량화 검사는 tests/retention-db.test.ts도 UPDATE한다. 주 에이전트가 이전용 격리 컨테이너만 재시작해 12.19 #1·#2, 12.20 #1 보존과 12.20 #2 신규 발급을 확인한다.
- AC-4 wallet-db·betting-db에서 두 계정과 페이지 경계를 넘는 자료로 양 페이지 식별자 순서·건수·금액·설명, 다른 사용자 참조나 연결 실패 시 날짜·번호가 없음을 확인한다.
- AC-7 race-arena-sync에서 재연결 후 늦은 이전 상태를 무시하고 새 UUID와 리플레이 경로를 유지하는지 본다. betting-db에서 자정 전에 연 경기 10P 1위 정산은 실제 지급 30P, 순증 20P, 승리 전적 1회로 확인한다. 기존 tests/rankings-db.test.ts의 전 기간 접수 후 현 기간 정산과 tests/achievements-db.test.ts의 업적 중복 방지를 별도 격리 DB에서 각각 pnpm exec tsx --conditions=react-server --test tests/rankings-db.test.ts 및 pnpm test:achievements:db로 확인한다. 이전 전후 리플레이·포인트·전적·업적 증거도 비교한다.
- 수동 확인에는 취소, 이전 티켓, 긴 금액을 포함한다. 재현 불가 상태는 단위·통합 검사 근거와 구별해 기록한다.
