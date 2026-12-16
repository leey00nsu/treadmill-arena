# Implementation Plan: race-data-retention

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261216023808GHMJTY
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-16
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261216023808GHMJTY-race-data-retention/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 실패 및 재개 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 1e13b8fdc55dcfce267d89a592e5b091f434666947c3b087cd4367741a77ca2b
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: a0dc4954f2762b3ad62072aee34a6b3ee6bb990d7975a3c9891638144963ab4c
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 경주 실행기 | 기존 Node.js 실행기와 PostgreSQL 17·Drizzle | 경주 소유권·DB 시계와 트랜잭션을 재사용한다. |
| 관리자 | 기존 Next.js 관리자 API와 픽셀 UI | 서버 권한과 읽기 전용 상태를 일치시킨다. |
| 테스트 초기화 | 배포와 분리한 오프라인 운영 절차 | 기존 서비스와 자동 실행 경로에서 격리한다. |

## 아키텍처

1. 기존 활성 실행기가 별도 연결과 제한 시간으로 소량씩 정리한다. DB 시각의 finished_at 또는 cancelled_at 기준 168시간 경과, 최신 라운드 제외, 종료 상태의 무결성과 정산·관련 활동·응원·전원탈락 후속 처리까지 확인한다. 경합은 건너뛰고 잠금 후 소유권과 보호 조건을 재검사한다. 미처리 선두에 가로막히지 않게 순환한다. 경기와 모든 출전 행은 한 트랜잭션으로 변경한다. 장애와 배포 전환 시 다음 주기에 재개한다.
2. 경량화 표식으로 활성 경기와 구분한다. 출전 당시 이름과 ID, 순위·탈락·풀·트랙·버전·종료 틱·결과 사유·감사 키와 파일 참조는 유지하고 중복된 충돌체·스냅샷 필드·결과 상세·중계표 등을 제거한다. 최신 회차의 회전 상태와 현재 레이서 원본은 보호한다. 기존 정산·도감·랭킹·로그 조회와 DB 무결성을 보장한다. 업적은 payload 즉시 제거를 유지하고 처리 후 720시간이 된 불필요한 잔여 상세만 허용 목록으로 처리한다. 안전한 대상이 없으면 0건을 보고한다.
3. replay_url과 falls_url의 기존 디렉터리 추출에 맞는 인덱스로 64개 단위 참조 조회를 개선한다. 혼합 참조·비정상 경로·24시간 및 고아 재확인, 소유권 검사는 보존한다. 실행기는 DB·리플레이 용량과 집계 시각, 대상·보호 사유, 처리 수·성공·실패를 제한된 상태로 기록한다. 관리자는 집계 스냅샷을 읽기만 한다. 웹 조회로 디스크 전수 검사나 정리를 시작하지 않는다.
4. 이번 배포용 초기화는 별도 고정 식별자의 단발 도구로만 수행한다. 대상 DB·볼륨·테스트 인스턴스와 실제 중단 상태를 대조하고 불일치·미확인은 거부한다. 지정 서비스만 외부에서 정지하고 재기동·자동 배포 경합을 막는다. 활성 세션과 잠금 및 쓰기 경합을 검사한다. DB와 파일의 단계별 상태를 초기화 대상 밖에 보존한다. 기존 파일을 같은 볼륨 내 격리하고 명시한 테이블만 트랜잭션으로 비우며 초기 상태·시퀀스와 완료 증거를 함께 기록한다. 부분 실패 시 재개 지점부터 복구하고 신규 자료에는 접근하지 않는다. 완료 전에는 서비스 재개 금지. 일반 앱·마이그레이션·관리자 UI에 초기화 진입점은 없다.

## 파일 구조

- 01. src/shared/db/schema.ts, drizzle/ 및 meta, src/features/race-lifecycle/의 main·store·replay-retention 및 신규 정리 모듈, 필요한 조회 타입과 격리 검증 코드.
- 02. src/entities/admin, src/features/admin, src/app/admin 및 기존 관리자 API와 테스트. 상태 집계는 01에서 제공한다.
- 03. scripts/runtime/ 하위 별도 오프라인 도구·격리 검증 및 운영 문서. 배포 이미지 내 별도의 자동 호출을 만들지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001은 경량화와 참조 검사, D002는 운영 집계, D003은 되돌리기 어려운 테스트 초기화와 자동 실행 분리를 다룬다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 기존 실행기와 관리자 경계를 유지한다. 보존 규칙, 정리 상태와 일회성 운영 절차를 갱신한다. 별도 서비스나 진입점 변경은 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/runtime-deployment.md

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

- **지원해야 하는 동작**: 자동 정리, 대상 보호, 관리자 조회 및 단발 테스트 초기화.
- **전제조건**: PG17, 현재 실행 권한, 구·신형 경기, 기록된 DB 시각. 초기화는 별도로 정지한 전용 환경에서만 가능하다.
- **성공 후 보장**: 정상 정리로 사용자 내역, 전적, 계정 권리와 재시도 결과가 변하지 않는다. 초기화 이후 최초 편성은 1이다.
- **중요한 실패 후 보장**: 경량화는 경기 단위 롤백, 실패 상태 기록 및 다음 주기 복구. 초기화는 중단을 유지하며 반복 실행 시 새 자료가 보존된다.
- **의도적으로 지원하지 않는 사례**: 운영 중 전체 리셋, 장기 보존 기록의 자동 삭제, 파일시스템 즉시 반환 보장.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·2 FR-1 | ADD | PG 통합 | 조기 정리·처리 기아 | 종료·취소 각각 168시간 전후 ±1ms와 정각, 미정산·최신·불명 행 원본 불변 및 보호 해제 후 1회 |
| AC-3 FR-1 | ADD | DB·서비스 | 과거 이름·전적 손상 | 구형·일반·연장·취소·전원 탈락에서 변경 전후 실제 조회값과 원장 해시 대조 |
| AC-4 FR-2 | ADD | DB | 보상 재지급 | 720시간 ±1ms와 정각, 미처리·재처리·기존 관전·응원·관리자 조치 및 전체 랭킹 동등성 |
| AC-5 FR-3 | UPDATE | 파일·DB | 혼합 참조 삭제 | 24시간 전후와 정각, 정상·고아·외부·링크·재참조·중단에서 미리 지정한 생존 경로 목록 일치 |
| AC-6 FR-4 | UPDATE | API·화면 | 노출·거짓 0건 | 관리자 200, 무권한·강등 기존 쿠키 404, 고정 표본 집계와 실제 파일 바이트 대조, 조회 전후 쓰기 0 |
| AC-7 FR-4 | ADD | PG·실행기 | 부분 반영·중복 정리 | 두 실행기·타임아웃·중간 예외·소유권 전환 뒤 부분 변경 0, 정상 정리 1회와 다음 경기 정상 출발 |
| AC-8 FR-5 | ADD | 격리 통합 | 잘못된 대상·재초기화 | 가짜 대상·활성 실행기·중복 실행 차단, 계정/세션·게임·파일 0, 기본 12종·배포 상태·마이그레이션 보존, 첫 라운드 1, 다음 배포 후 신규 표본 유지 |

### 의도적으로 제외하는 테스트

실제 서비스 파괴 시험과 외부 Google 로그인 자동화는 제외한다. 격리된 실제 인증 세션과 같은 제공자 식별자의 재가입 경로로 대체하며 직접 OAuth 완료 여부는 구분한다.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 01은 격리 PG17에서 pnpm db:generate 및 pnpm db:migrate, 기존 0024·빈 DB·강제 실패 롤백·재적용을 확인한다. tests/retention-db.test.ts 추가 및 tests/race-publication.test.ts 보강. pnpm exec tsx --conditions=react-server --test tests/retention-db.test.ts 및 pnpm test:race. pnpm test:achievements:db, pnpm test:betting:db, tests/rankings-db.test.ts·runtime-db.test.ts는 별도 격리 DB에서 개별 실행한다.
- **태스크 완료 전**: 매 작업 pnpm lint, pnpm typecheck, git diff --check. 01은 pnpm build:race, 02는 pnpm build와 기존 tests/admin-api.test.ts·admin-db.test.ts를 확장해 개별 실행한다. 03은 tests/retention-reset.test.ts를 추가한다. DB 테스트는 pnpm exec tsx --conditions=react-server --test <파일>로 각각 실행한다. 격리 볼륨과 PG에서 파일 이동 전후·DB 실패·커밋 직후·정리 후 재실행, 잘못된 대상, 동시 호출, 재부팅·재배포를 재현한다. 원래 쿠키 거절, 동일 Google 식별자 신규 사용자와 초기 잔액, 새 게임 기록·세션·파일 보존 및 외부 경로 불변을 확인한다.
- **Feature 완료 전**: 주 에이전트가 local verify로 lint·typecheck·build·test:auth·test:props·test:race·test:wallet·test:betting을 수행한다. 실서버 초기화는 이번 배포 전용 별도 작업이다.
- **수동/UI 검증**: 02에서 임시 Playwright로 실제 관리자와 비로그인·일반·강등 세션을 구분한다. 1280·390px에서 정상, 최초 미측정, 실패·오래된 측정, 긴 숫자 및 기존 관리자 탭을 확인한다.
- **전체 테스트 필요 여부**: Yes — DB·정산·배포 영향으로 설정된 전 항목과 위 격리 검증을 실행한다.

### 실패 및 재개 검사

- 01에서 7일 이상 중단된 동일 최신 경기로 정리 유무를 대조한다. 저장된 다음 중계 순환과 실제 다음 안내가 일치해야 한다. 정리 중 DB 오류를 주입해도 편성·마감 후 4초 출발·정산 1회가 유지되어야 한다. 전원 탈락 후속 처리와 동일 사건 재전송 전후 원장·지급 수·중복 방지 키를 직접 대조한다. 파일 검사와 삭제 사이에 소유권을 회수하고 이후 삭제가 없음을 확인한다.
- 03의 오프라인 단계마다 강제 실패시켜 실제 유지보수 차단 상태에서 가입·신규 편성이 불가능한지 확인한다. 복구 후 이전 격리 파일까지 0건이고 새 자료와 잠금 파일은 보존되어야 한다.

### 성능 측정

01 구현 전에 4089fe8의 쿼리·스키마 기준으로 먼저 측정한다. 동일 작업 디렉터리·PG17·호스트에서 재현 가능한 임시 스크립트와 seed 42로 10,000경기(일 700, 최신 4,900건 보호), 경기당 8~10명과 실제 형태의 결과·충돌체를 복제한다. 참조 조회는 10만 경기 표본도 비교한다. 날짜·환경·스크립트와 정확한 실행 명령을 원본에 기록한다. 동일한 64개 참조 적중·미적중 혼합, 워밍업 3회 후 20회 EXPLAIN ANALYZE BUFFERS 중앙값·p95·읽은 블록을 비교한다. 동일 초기 데이터에서 정리 전후와 별도 격리 재구성본의 행 바이트·테이블·인덱스·TOAST 점유량을 분리한다. 연간 255,500경기 및 4,900건 상세 유지로 환산하고 실측과 구별한다. 목표는 연간 3~5GiB 수준 이하와 장기 표본 조회 비용 감소다. 동일 부하에서 동시 경주 전이·정산 지연과 오류, 정리 시 추가 쓰기 비용을 보고하고 기한 초과나 정산 차이 0을 요구한다. 작업자는 원본을 임시 경로에 반환하고 주 에이전트가 D001과 artifacts/performance/에 보존한다.

## 관련 문서

[요구사항](spec.md) · [검증 및 결정](decisions.md) · [작업](tasks.md)
