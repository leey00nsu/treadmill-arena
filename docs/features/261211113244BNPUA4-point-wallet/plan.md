# Implementation Plan: point-wallet

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113244BNPUA4
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113244BNPUA4-point-wallet/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 오프라인 구제 차단과 기기 시각 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 40bd9648b32aa6ea2cb2822174d56dc973ab8aab2bc9ec372aceb83c361a5a18
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 54710a8ea96872d3cf7d246becbeb07f4156eefea5907369091c6b5b2b2e4a2e
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 저장 | PostgreSQL 17, Drizzle, pg | 같은 연결에서 행 잠금, 조건부 갱신, 원장 삽입과 롤백 |
| 요청 | Next.js Route Handlers, Better Auth | 기존 서버 세션으로 소유자를 결정하고 공개 경기와 분리 |
| 화면 | React, 공용 픽셀 컴포넌트와 Radix Dialog | 키보드·터치와 기존 검정 테마 유지 |
| 검증 | node:test, tsx, 격리 PG17, 임시 Chrome 자동화 | 실제 경쟁과 화면 상태를 서로 다른 관찰 지점에서 검사 |

## 아키텍처

### 01 · 잔액과 불변 원장

- user에 points 정수 NOT NULL DEFAULT 0 및 음수 금지 제약, lastDailyClaimAt timestamptz nullable을 추가한다. 신규·기존 계정 모두 0P이며 0원 원장은 만들지 않는다. Better Auth의 클라이언트 쓰기 가능 사용자 속성에 두 필드를 등록하지 않는다.
- point_ledger는 순서용 bigserial PK, userId FK(삭제 제한), type, 부호 있는 0 아닌 정수 amount, 음수 금지 balanceAfter, referenceId, description, createdAt timestamptz를 갖는다. (userId,type,referenceId) 유일성과 (userId,id) 조회 인덱스를 둔다. 기존 행 UPDATE·DELETE·TRUNCATE는 마이그레이션에 포함한 DB 트리거로 거부한다. 관리자 보정도 추후 새 거래로만 처리한다.
- 공용 거래 함수는 서버 내부에서 호출자의 Drizzle 트랜잭션을 받는다. 계정 행을 SELECT FOR UPDATE한 뒤 같은 거래 키가 있으면 동일 내용은 기존 결과로 반환하고 다른 금액 등 충돌은 거부한다. 중복 반환 시 현재 잔액과 과거 balanceAfter를 구분한다. 금액은 양의 정수 단위로 입력받고 방향에 따라 부호를 부여한다. int4 범위 밖이나 잔액 초과를 거부한다.
- 잠근 행에서 points >= 차감액 또는 지급 후 상한 이내 조건으로 UPDATE RETURNING하고 같은 트랜잭션에서 원장을 삽입한다. 실패는 예외를 전파해 전체 롤백한다. 여러 사용자에 대한 후속 거래는 ID 순으로 잠근다. 조회는 계정 기준 단일 스냅샷으로 최신 ID부터 20건씩, 다음 커서는 마지막 ID 미만으로 조회한다. ID는 문자열로 전달한다.

### 02 · 서버 보상 규칙

- 출석은 계정 잠금 획득 이후 DB clock_timestamp() 한 번으로 한국 날짜와 지급 시각을 정한다. 조회 시 같은 기준으로 날짜·다음 자정·수령 여부를 반환한다. 요청한 화면 날짜와 현재 날짜가 다르면 쓰기 없이 만료를 반환한다. 날짜 및 경기 키는 각각 DAILY + YYYY-MM-DD, RELIEF + 경기 ID다. 10P 지급과 lastDailyClaimAt은 같은 거래로 갱신한다.
- 구제는 외부 요청으로 노출하지 않는다. 서버가 로그인 사용자와 대상 경기, 입장 또는 새 편성 사유를 전달하고 계정 잠금 뒤 같은 트랜잭션에서 주입된 조회 함수가 호출 시점에 해당 계정이 이 경기의 관전 연결을 유지 중인지, 미정산 베팅과 경기 ID·접수 상태·마감 시각을 다시 읽는다. 후속 베팅 서버가 인증된 관전 연결과 경기 식별자를 대조해 활성 여부를 제공한다. 세션만 남았거나 관전을 종료했거나 연결이 미확인이면 거부한다. 클라이언트 자기 신고는 신뢰하지 않는다. 마감과 경합하지 않도록 경기 행 잠금과 베팅 변경 시 같은 계정 잠금을 호출 계약으로 정한다. 잠금 획득 후 서버 시각이 마감 미만이고 BETTING, 잔액 0, 미정산 없음이 모두 확인되어야 1P를 지급한다. 조회 오류는 롤백하고 미확인은 지급하지 않는다.
- 실제 경기 이벤트 구독이나 베팅 테이블은 추가하지 않는다. 테스트에서는 같은 접속의 격리된 자격 자료로 호출한다. 출석과 구제는 같은 계정 잠금에서 직렬화하므로 AC-7 순서가 보장된다.

### 03 · 본인 조회와 수령 화면

- GET /api/wallet은 본인의 현재 잔액·오늘 출석 상태·한국 날짜·다음 자정·원장과 다음 커서를 제공한다. POST /api/wallet/daily는 화면에 표시된 날짜만 JSON으로 받는다. 로그인 세션은 매번 getAuthenticatedSession으로 재검증한다. 요청자가 지정한 사용자·금액·역할·지급 종류를 거부한다. POST는 BETTER_AUTH_URL의 origin과 요청 Origin이 일치해야 한다. 공용 증감·구제 API는 없다.
- 응답은 private, no-store다. 비로그인 401, 다른 출처 403, 잘못된 입력 400, 날짜 만료 409, 서버 장애 503으로 구분한다. 내부 예외·계정 식별자는 노출하지 않는다. 이미 받은 오늘 보상은 추가 쓰기 없이 현재 정보를 제공한다. DB 연결은 런타임에 지연 생성해 재사용한다.
- src/app/arena/page.tsx에서 보상 진입점과 기존 로그인 기능을 조합하고 Arena와 Roster에 슬롯으로 전달한다. 헤더의 설정과 중계 연결은 유지한다. 데스크톱 출전 명단 및 모바일 베팅 탭에서 보상 창을 연다. 검정 픽셀 테마로 잔액, 출석 10P 받기, 원장 내역과 더 보기를 제공한다. 미연결 보상이나 예시 잔액은 표시하지 않는다.
- 모달 열기·탭 복귀·한국 자정에 상태를 다시 읽고 이전 요청은 취소하거나 무시한다. 날짜 만료는 갱신 후 새 클릭을 기다린다. 세션 만료 시 개인 정보를 비우고 수령 시 기존 Google 로그인 모달을 제공한다. 인증 복귀 경로 /auth/return → /는 유지하며 자동 수령하지 않는다. 제출 중 버튼 잠금, 성공 후 첫 페이지 갱신, 실패 시 재조회·재시도, 닫을 때 초점 복귀를 제공한다. 수령 성공 뒤 조회만 실패해도 기존 성공을 실패로 바꾸지 않는다.

## 파일 구조

- src/shared/db/schema.ts와 drizzle/ SQL·meta, src/entities/wallet/ 거래·원장 조회·서버 보상 정책
- src/app/api/wallet/ 및 src/app/arena/page.tsx, src/features/point-wallet/ 모달과 상태, src/features/arena-playback/ 슬롯, src/features/sign-in/ 로그인 진입점
- tests/wallet.test.ts, tests/wallet-db.test.ts, package.json, docs/.lee-spec-kit.json

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 지급 순서와 재시도, 실제 베팅 연결 이전의 자격 신뢰 경계를 [D001](./decisions.md#d001-계정별-거래와-보상-자격-2026-12-12)에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 기존 PRD의 경제·데이터·인증 절에 일일 기준과 마이그레이션, 자격 제공 경계, 인증된 지갑 계약을 명시한다. 기존 설치 경로를 유지한다. README 편집은 범위 밖이다.
- **Targets**: docs:prd/treadmill-arena-prd.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 보상 모달의 실제 상태와 초점, 모바일 배치 |
| api-data-contract | UPDATE | docs:prd/treadmill-arena-prd.md | 본인 조회와 수령, 원장 불변성 |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~7의 계정별 원장, 출석과 구제 규칙, 인증된 직접 수령과 재시도
- **전제조건**: 마이그레이션된 격리 PG17과 유효한 DB 세션, 구제는 신뢰할 수 있는 서버 조회가 제공된 경우
- **성공 후 보장**: 원장 금액 누적합과 거래별 balanceAfter 및 최종 잔액이 일치한다.
- **중요한 실패 후 보장**: 부분 지급이나 개인 정보 노출 없이 공개 경기를 계속 관전한다.
- **의도적으로 지원하지 않는 사례**: 유료 충전, 현금 교환, 임의 대상 지급, 실제 베팅·자동 구제 호출, 전체 마이페이지

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-2·3 | ADD | DB 통합 | 동시 초과 차감과 부분 커밋 | 별도 연결의 SQL 누적합, 실제 원장 행 수 |
| AC-1·4·5·7 | ADD | 단위·DB 통합 | 자정 오지급, 중복, 경합과 미확인 구제 | 고정 UTC 입력, 기대 KST 날짜와 10/11P |
| AC-3·6 | ADD | 요청 단위·임시 HTTP 및 Chrome | 타인 정보, 로그인 우회, 재시도 중복 | 두 계정 쿠키, 직접 SQL 조회와 화면 비교 |

### 의도적으로 제외하는 테스트

- 외부 Google 로그인을 자동화하지 않는다. 로컬 세션으로 요청 권한을 검증하고 Google 실제 완료 여부를 별도로 표시한다. 실베팅과 경기 연결, GPU 프레임 비교는 이번 범위에서 제외한다.

### 검증 실행

- **구현 중**: 01에서 pnpm test:wallet(외부 연결 없는 tests/wallet.test.ts)을 package.json 및 workflow.featureChecks에 추가한다. 수동 통합 명령 pnpm test:wallet:db는 tests/wallet-db.test.ts에서 전용 임시 DB 주소가 없으면 중단한다. 기존 DATABASE_URL로 대체하지 않는다. 전용 PG17 컨테이너와 무작위 DB를 주 에이전트가 준비·정리한다.
- **태스크 완료 전**: 각 단계 pnpm lint, pnpm typecheck, pnpm test:wallet, 격리 환경에서 pnpm test:wallet:db. 01은 pnpm db:generate 결과 검토 후 빈 DB와 기존 계정이 있는 0004 DB에서 pnpm db:migrate를 두 번 실행한다. 별도 DB에서 SQL 후반 객체명 충돌로 실패시켜 변경 열·테이블·적용 이력의 부재를 확인하고 충돌 제거 후 재적용한다. 10P에서 독립 연결 2개가 각 7P 차감을 병렬 요청해 한 건과 잔액 3P만 남아야 한다. 동일 키 반복·다른 금액·0·음수·상한, 원장 쓰기 직전 강제 실패, UPDATE·DELETE·TRUNCATE 거부와 기존 사용자 보존을 검사한다.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, DB 환경 없는 pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet 및 격리 DB 검사. docs-audit --enforce와 workflow-audit도 확인한다.
- **수동/UI 검증**: 03에서 격리 앱의 미인증·로그아웃 후 이전 쿠키·두 실제 테스트 세션·다른 Origin·사용자와 금액 위조·잘못된 커서를 요청해 HTTP 상태와 원장 무변경을 확인한다. 동일 세션 두 탭에서 병렬 수령, 21건 이상 내역의 페이지 경계와 타인 차단, 지연·실패·응답 유실 뒤 재시도, 모달 재진입과 자정 갱신을 검사한다. 360·1280px Chrome에서 로그인 안내·터치·키보드·초점과 열린 모달 뒤 중계 지속을 확인한다. 같은 계정으로 서울과 미국 서부 시간대에서 각각 기기 시계를 ±24시간 변경하고 서버 기준일과 수령 가능 상태가 같은지 검사한다. 같은 한국 날짜에 두 창에서 수령해도 SQL상 10P 한 건이어야 한다.
- **전체 테스트 필요 여부**: Yes — 공용 DB 스키마와 인증된 요청 경계 변경을 포함한다.

### 보상 경계 검증

- 02에서 서버 내부 시계 대역으로 2026-12-12 14:59:59Z와 15:00:00Z에 각각 12일·13일을 기대한다. 두 번의 직접 수령은 20P, 이전 날짜 재전송은 0건 추가다. 공개 입력으로 시각을 바꿀 수 없다.
- 독립 연결을 사용해 동일 날짜·동일 경기 요청을 각각 10개 동시에 보낸다. 구제 후 다시 0P로 차감해 같은 경기 재시도를 검증한다. 잠금 대기 중 자정·마감 통과, 미정산·미확인·양수 잔액·경기 불일치·닫힌 경기·입장과 새 편성을 구분한다. 유효 세션만 남은 관전 종료, 다른 경기 연결, 접속 미확인, 잠금 대기 중 연결 해제는 모두 지급과 원장 추가 0건이다. 잠금 획득 순서를 제어해 10P 단일 행과 1P→11P 두 행을 각각 확인한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
