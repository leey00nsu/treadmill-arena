# Implementation Plan: single-bet-per-race

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261216072545CYAYGQ
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-16
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261216072545CYAYGQ-single-bet-per-race/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 접수 후 재조회 실패 및 과거 취소·랭킹 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: a0be7bd9ee618f530f95ba728beb882c8cdaeeb5f5326e12d467f3c3e45f6254
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 9560f4b9e8d4395c2c99912e3de981bc8723f3f9390cd8f9c329a50bea349b18
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 접수 | Next.js Route Handler, Drizzle, PostgreSQL 17 | 계정 잠금과 불변 원장, 경기 잠금 순서를 재사용 |
| 화면 | TypeScript, React, CSS Modules, 기존 픽셀 컴포넌트 | 관찰과 실제 접수 상태를 분리하고 반응형 패널 유지 |
| 검증 | tsx, node:test, 격리 PostgreSQL, 임시 Playwright | 실제 동시 쓰기와 브라우저의 응답 유실을 독립 확인 |

## 아키텍처

### 01. 서버 접수와 정산 호환 (AC-1, 4~6)

- POST /api/bets는 기존 세션·지갑 범위와 입력 검사를 유지한다. 지갑 잠금 후 계정과 요청 ID로 영수증을 먼저 확인한다. 동일 경기·레이서·금액·ALL-IN 여부가 일치하면 마감 뒤에도 200과 기존 영수증을 반환한다. 내용이 다르면 409 KEY_CONFLICT다. expectedBet은 기존처럼 사전 조건이며 요청 동일성에 포함하지 않는다.
- 새 키에는 경기 잠금, 배포 전환·마감 및 출전 확인을 적용한다. 기존 베팅이 있으면 같은 레이서도 409 BET_CHANGED, 다른 레이서는 409 TARGET_LOCKED로 거절한다. 구버전의 expectedBet 생략·0·기존 합계 모두 증액 불가다. 베팅이 없더라도 양수 expectedBet은 불일치로 거절한다. 잔액과 한도, 마지막 DB 시각 검사를 유지한다.
- 금액 갱신 분기를 제거한다. 신규 행·장착 스냅샷·풀·예약 지급액·포인트 차감·원장·영수증은 같은 트랜잭션에서 한 번만 기록한다. 실패 시 전체 롤백하고 다음 유효한 시도를 허용한다. 기존 bets의 계정·경기 고유 키와 쓰기 경로를 사용하며 마이그레이션과 기존 데이터 수정은 없다.
- GET /api/bets/receipt는 지갑 잠금 안에서 원 영수증 우선 조회. 미발견 시 최신 경기가 열려 있어도 본인 베팅이 있으면 openRaceId를 null로 돌려 기존 클라이언트 재시도도 제한한다. 새 클라이언트는 null을 마감으로 단정하지 않고 본인 경기 스냅샷과 대조한다. 타인 내역은 노출하지 않는다. 접수·조회 경로 모두 기존 잠금 순서를 유지한다.
- 이전 합산액과 복수 영수증을 읽는 정산·순위·업적·관리자 조회는 유지한다. 과거 합산 지급과 전원 탈락 시 ALL-IN 판정을 현재의 반복 접수 요청으로 만들지 말고, 격리 DB에 이전 형식의 일관된 행을 넣어 검증한다.

### 02. 접수 확인과 복구 (AC-1, 4~6)

- useBets에서 내역 페이지와 별도인 currentRaceId/currentBet 및 현재 scope로 확정 여부를 판단한다. 같은 경기 확정 뒤 신규 전송과 수동 재시도 모두 차단한다. 전송 중·확인 중에는 버튼과 직접 호출 모두 잠근다. 응답을 잃으면 원 요청의 저장된 키로 조회만 반복한다. 세션 교체·탭 복귀·새 경기에서 이전 비동기 응답이 현재 선택을 덮지 않게 한다.
- POST 성공과 충돌은 잔액·현재 베팅을 다시 읽는다. BET_CHANGED, TARGET_LOCKED는 새로 확인한 본인 베팅이 있을 때만 이미 베팅했다고 알리고 실제 대상과 금액을 표시한다. 기존 행이 없을 때는 불일치 안내 후 다시 선택하게 한다. 새로 읽기 실패 시 입력을 잠그고 조회 복구 경로를 유지한다.
- 원 영수증이 존재하면 원 요청과 대조하고 지갑 갱신 성공까지 보존한다. 영수증 미발견 시 최신 본인 상태를 확인하고, 동일 경기 확정이 있으면 재시도를 없애고 해당 결과를 표시한다. 증거 불충분·오류·범위 불일치에는 재전송하지 않는다. 원 요청이 없고 서버가 해당 경기를 열어 두었으며 본인 미접수·세션·마감 시각까지 맞을 때만 같은 요청을 직접 재시도한다. 확인 뒤 늦게 도착한 요청도 서버가 중복 차단한다. stale 응답이나 다른 탭의 거래를 원 요청 성공으로 표시하지 않는다.

### 03. 경기장 완료 패널 (AC-1~3, 5~6)

- 확정 전에는 경기당 1회와 변경 불가를 안내하고 선택 금액만으로 배수별 지급을 미리 보여준다. 1P·5P·10P·ALL-IN, 현재 잔액 재검사와 저장 실패 시 전송 중단을 유지한다. 신규 요청의 expectedBet은 0으로 보낸다.
- 확정 후 남은 베팅 시간에는 금액 버튼과 확정 버튼을 DOM에서 제거하고 완료 상태, 실제 대상·금액, 잔액 및 확정액 기준 지급표를 노출한다. 상태 안내를 읽을 수 있게 하고 버튼 제거 후 키보드 초점과 스크롤을 확인한다. 기존 합산액은 기록된 총액을 사용한다. 마감 후 기존 경주·결과 표시와 비로그인 진입을 보존한다.
- 관찰 카드와 베팅 배지를 구분한다. 능력치와 카메라는 관찰한 카드에 맞추고 완료 정보·내역·응원 기본값은 실제 베팅에 연결한다. 모바일 자동 이동은 입력 가능한 경우만 허용한다. 개인 입력과 전체 풀·최다 베팅 표시를 분리한다.

## 파일 구조

| 작업 | 변경 대상과 경계 |
| --- | --- |
| 01 | src/entities/betting/store.ts, 필요 시 src/app/api/bets/handler.ts, tests/betting-db.test.ts, tests/achievements-db.test.ts. schema.ts, settlement.ts와 spectator-activity.ts는 호환 확인 대상 |
| 02 | src/features/arena-playback/use-bets.ts, bet-ticket.ts, betting.tsx의 재시도 안내, tests/betting.test.ts |
| 03 | 같은 디렉터리의 roster.tsx, betting.tsx, betting.module.css 및 필요 시 roster.module.css, tests/race-cheer-display.test.ts의 설명과 관찰 사례 |

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에 계정 잠금 안에서 추가 접수를 거절하는 순서와 기존 복수 영수증 보존, 미접수 복구 조건을 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 제품 문서의 누적 입력·지급 및 반환 예시, API 충돌·복구, 참여 지표·업적·응원 기본값과 화면 규칙을 수정한다. 시스템 구성과 실행·배포 절차는 유지한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:designs/design-system.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| api-data-contract | UPDATE | docs:prd/treadmill-arena-prd.md | 기확정 충돌과 영수증 미발견 시 재시도 조건 |
| design-system-ux | UPDATE | docs:designs/design-system.md | 입력을 완료 표시로 교체하고 관찰 시 자동 이동 제한 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 계정당 경기별 한 번만 수락하며 원 영수증 재조회와 자유 관찰을 허용한다.
- **전제조건**: 유효한 로그인, 열린 경기와 출전, 허용 금액, 잔액과 예약 여유.
- **성공 후 보장**: 첫 대상·금액 고정, 지급 예측 일치, 차감과 참여는 한 번.
- **중요한 실패 후 보장**: 중복·오류에 추가 쓰기 없음. 미확정은 조회 우선, 실제 미접수만 재시도한다.
- **의도적으로 지원하지 않는 사례**: 확정 후 증액·취소·교체, 과거 이력 재계산.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·4·5 | UPDATE | 통합 | 다른 키·직접 API·재전송 중복 차감과 충돌 오판 | tests/betting-db.test.ts에서 별도 SQL 연결로 잔액, 원장, 풀, 장착, 참여·영수증 건수와 응답 대조 |
| AC-4·6 | UPDATE | 통합 | 합산 내역 손상과 장착·ALL-IN 업적 누락 | tests/betting-db.test.ts와 tests/achievements-db.test.ts의 과거 행에서 1P 두 건의 3위 3P, 5P+10P 반환 15P 한 건과 업적 판정 |
| AC-5·6 | UPDATE | 단위 | 원 요청 불일치와 기확정 재시도 | tests/betting.test.ts에서 신규·이전 티켓 및 재시도 가능 조합을 명시한 기대표와 대조 |
| AC-2·3 | UPDATE | 단위 | 관찰·지연 조회로 응원 기본값 변경 | tests/race-cheer-display.test.ts에서 실제 베팅, 수동 선택, 계정·라운드 교체 예시 |
| AC-1~6 | NONE | 비테스트 | 상태별 입력·완료 전환과 다중 탭 | 임시 브라우저 시나리오로 DOM·요청·공개 집계와 별도 DB 대조. 상설 E2E 도구 추가 없음 |

### 의도적으로 제외하는 테스트

- 프레임워크 렌더 내부, 실제 Google OAuth와 운영 포인트 거래, 물리 승률 재측정은 제외한다. 기존 영수증 보존과 사용자에게 보이는 결과는 검증한다.

### 검증 실행

- **구현 중**: 각 작업에서 pnpm typecheck 및 관련 검사. DB 검사는 루프백 전용 임시 PostgreSQL 17에 각각 betting_test_ 및 achievements_test_ 접두사와 임의 16진수를 붙인 빈 DB로 수행한다. DATABASE_URL과 해당 BETTING_TEST_DATABASE_URL 또는 ACHIEVEMENTS_TEST_DATABASE_URL을 같은 격리 주소로 놓고 각 DB에 pnpm db:migrate 후 해당 스크립트를 실행한다.
- **태스크 완료 전**: 각 작업에서 pnpm lint, pnpm typecheck, git diff --check. 01은 pnpm test:betting:db, pnpm test:achievements:db 전체. 02는 pnpm test:betting 및 아래 복구 사례. 03은 pnpm exec tsx --test tests/race-cheer-display.test.ts 및 아래 화면·통합 사례. 문서 변경 시 npx lee-spec-kit docs-audit --json --enforce.
- **Feature 완료 전**: 설정 순서대로 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting. 별도 DB 두 검사도 최종 변경에 재확인한다. 로컬 검증 단계의 자동 검사와 태스크별 추가 검증을 구분한다.
- **수동/UI 검증**: 격리 DB에 pnpm db:seed:racers 후 로컬 앱 및 경기 루프에서 테스트 세션 두 개와 브라우저 여러 탭을 사용한다. 응답 유실·지연·조회 실패는 Playwright 라우팅으로 모의하고 실제 쓰기 여부는 DB로 대조한다.
- **전체 테스트 필요 여부**: Yes — 포인트, 경기 집계, 개인 내역과 업적에 걸친 변경이다.

1. 01에서 20P 계정이 같은 경기 5P를 먼저 확정하면 잔액 15P, 예약 15P, BET −5P 한 건, 해당 풀 +5P, 참가자 +1을 확인한다. 같은 대상과 다른 대상, expectedBet 생략·0·5, 변경 키 내용, 마감 후 재전송을 검사한다. 새 키끼리 동시 요청은 같은 대상과 다른 대상 각각 실행하고 성공한 요청의 금액만 남아야 한다. 별도 계정·다음 경기의 성공, 잔액 부족·기한 초과·저장 중 실패 시 부분 쓰기 없음과 허용 시 재접수를 확인한다.
2. 02에서 원 POST 도달 전 차단, 커밋 후 응답 유실, 영수증 조회 실패 후 복구, A탭의 미도달 요청을 B탭이 선점한 경우, 재시도 직전 선점, 저장 차단을 구분한다. 조회 중 추가 POST 0건, 미접수에서만 같은 키 수동 재시도, 새로고침·탭 복귀·계정 교체 전후 원장과 화면 일치를 확인한다.
3. 03에서 1440·390·320px와 키보드로 로그인 전후, 금액 변경, 잔액 변동 ALL-IN, 완료, 카드 관찰과 추적, 내역·응원, 마감·결과·다음 경기를 본다. 수박 5P 확정 후 러버덕을 관찰해도 수박 5P와 15/10/7/5/0P를 유지하며 입력·추가 버튼 및 자동 이동이 없어야 한다. 현재 앱과 비교 보고서의 차이, 실제 검증 범위와 한계를 기록한다.

4. 02에서 POST 200 직후와 타 탭 선점으로 받은 409 직후를 각각 재현한다. 이어지는 GET /api/bets를 503으로 막고 금액·전송·재시도 비활성 및 추가 POST 0건을 확인한다. 조회를 복원하면 성공한 실제 레이서와 금액, 잔액이 표시되어야 한다. 같은 계정의 다른 탭이 다른 금액을 확정한 409에서는 거절된 금액을 표시하지 않는다. 03의 완료 패널에서 같은 두 시나리오를 반복한다.
5. 01의 tests/betting-db.test.ts에 과거 5P+10P 접수의 준비 취소를 별도로 구성한다. 잔액 20P에서 5P로 차감된 계정의 정산을 두 번 호출해도 원금 15P 반환 한 건, 잔액 20P, 예약 45P 해제, 두 영수증 유지, 승패·스트릭 불변이어야 한다. 같은 테스트 모음에서 공개 프로필과 5승 4패 뒤 복수 영수증의 과거 3위 승리 한 경기를 준비해 readRankings 전체 적중률이 6승 4패 60%인지 확인한다. 취소와 전원 탈락 환불은 분모에 포함하지 않는다. 10전 5승인 대조 계정보다 높아야 하며 중복 정산 전후 기록과 순위가 같아야 한다. 예상값은 고정한 승패 목록으로 계산하고 실제 순위 조회와 별도 SQL로 비교한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
