# Tasks: achievement-rewards

> 추적 정보, 태스크 목록, 완료 조건, 테스트 실행 기록을 유지합니다. 실제 태스크는 모두 태스크 목록에 두고 태스크마다 ID, 구체적인 Acceptance, Checklist를 작성합니다. 인수 조건이나 검증 경계가 서로 다른 작업은 따로 검증할 수 있도록 나눕니다.

## 태스크 규칙

- **상태**: 기본은 `[TODO]` → `[DOING]` → `[DONE]`; `workflow.agentReview.task.enabled=true`이면 `[DOING]` → `[REVIEW]` → `[DONE]`
- **구현 위임**: `workflow.agentExecution.task.enabled=true`이면 설정된 worker가 반환된 `workerContract`를 따르고 `workflow-stage` 재호출이나 재위임 없이 직접 실행하며, 프로젝트 코드와 태스크 범위 검사만 담당합니다. 메인 에이전트가 이 문서, 태스크 상태, 커밋, 승인, 원격 작업을 유지합니다.
- **태스크 공유 / 확인**:
  - `[TODO] → [DOING]`: 시작 전 태스크 제목을 공유하고 `tasks.md`에서 상태를 함께 갱신합니다
  - `[DOING] → [REVIEW]/[DONE]`: 완료 전 결과/검증을 공유하고 같은 수정에서 `Acceptance`와 `Checklist`를 함께 갱신합니다
  - `[REVIEW] → [DONE]`: 완료 전에 반환된 리뷰 Round와 fresh 태스크 리뷰 Evidence, Decision, Reviewed Head, Reviewed Tree를 기록합니다
  - 태스크 상태 변경 전에 승인이 필요한 경우는 문서화된 review checkpoint 또는 원격/파괴적 작업 직전뿐입니다.
  - 워크플로우가 요구하지 않는 standalone `OK` 승인 단계는 만들지 않습니다.
  - 해당 태스크의 `Checklist`에 unchecked 항목이 남아 있으면 `[DONE]`으로 전환하지 않습니다.
  - `workflow.agentReview.maxRounds`는 fresh 리뷰의 최대 실행 횟수입니다. 마지막 허용 Round가 `changes_requested`이면 지적을 한 번 반영하고 남은 finding과 그 결과의 target 변경을 잔여 위험으로 보존한 뒤, 추가 리뷰나 사용자 승인 없이 리뷰 게이트를 자동 완료합니다. `maxRounds=1`이면 Round 2는 없습니다. `blocked`는 자동 완료하지 않습니다.
- **PRD 매핑(권장)**: 각 태스크 라인에 `[PRD-FR-001]` 또는 `[PRD-SCOPE-V1-DESKTOP-EDITOR]` 같은 기존 PRD 요구사항 ID 태그를 추가하거나, PRD와 무관한 태스크는 `[NON-PRD]`로 표시하세요.
  - 단, `tasks.md`에서 PRD ID를 임의로 만들지 마세요. `docs/prd` 또는 상위 요구사항 문서에 먼저 정의된 ID만 참조해야 합니다.
  - 레거시 문서에 아직 PRD ID가 없다면, 먼저 원문 요구사항 문서에 ID를 backfill한 뒤 `spec.md`의 `PRD Refs`와 태스크 태그를 함께 맞추세요.
  - `[NON-PRD]`는 내부 구현 작업 전용입니다. 사용자 동작, acceptance criteria, 범위가 바뀌는 태스크라면 PRD를 먼저 backfill하고 `[PRD-...]`로 태깅하세요.
- **디자인 시스템 동기화(조건부)**: `docs/designs/design-system.md`를 변경하는 태스크는 영향 받는 디자인 문서, token/theme, 공통 UI, Storybook/workbench와 검증을 같은 task의 `Checklist`에서 추적하세요. 영향이 없는 영역은 변경하지 말고 영향 여부만 확인합니다.

---

## 로컬 추적 정보
- **문서 상태**: Approved
- **레포**: treadmill-arena
- **브랜치**: `feat/261213155138N6MB4N-achievement-rewards`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261213155138N6MB4N-achievement-rewards/decisions.md
- **Feature 리뷰 Decision**: decision: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 716ece699fe42eb07952985c632d43ed41ac45b7
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 8733316e811baf2e87e59333efb1b9cd730db42d
  - Feature 리뷰가 확인한 project code tree SHA

---

## 태스크 엔트리 포맷

```markdown
- [TODO][PRD-FR-001] T-{feature-ref}-01 {태스크 제목}
  - Date: YYYY-MM-DD
  - Acceptance:
    - (검증 조건)
  - Checklist:
    - [ ] (서브 태스크)
  - Docs:
    - (docs 디렉터리 기준 `docs:<path>` 또는 프로젝트 루트 기준 `project:<path>` 대상을 사용하거나 이 섹션을 생략)
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -
```

> 위 예시의 `PRD-FR-001`은 가능한 `PRD-*` key 중 하나일 뿐입니다. 아직 PRD 원문에 정의되지 않았다면 태스크에 먼저 넣지 마세요.
> 처음엔 탐색/내부 작업이었더라도 제품 요구사항 변경으로 이어졌다면, `NON-PRD`로 두지 말고 PRD를 먼저 갱신한 뒤 `[PRD-...]`로 재태깅하세요.

---

## 태스크 목록

> 아래에 태스크를 추가하세요. **최소 1개가 필요**합니다.
> 태스크는 하나의 순차 리스트로 유지하고, 위에서 아래 순서 자체를 실행 우선순위로 취급하세요.
> 새 태스크 append에는 `npx lee-spec-kit task add <feature-ref> --title "..." --ref NON-PRD --acceptance "..." --check "..." --doc "docs:prd/system-architecture.md"` 사용을 우선하세요.
> 새 태스크는 마지막 기존 태스크 아래에 완전한 태스크 블록으로 추가하세요. `PRD-FR-001`이나 `PRD-SCOPE-V1-DESKTOP-EDITOR`처럼 이미 정의된 PRD key를 사용하거나, 내부 작업이면 `[NON-PRD]`를 사용합니다.
> placeholder 상태의 `Acceptance` / `Checklist`를 그대로 두지 마세요. 구체 항목이 아니면 구현을 시작하지 않습니다.
> 수동 편집이 필요하면 현재 태스크 근처가 아니라 `태스크 목록`의 마지막 기존 태스크 block 아래에만 append 하세요.

---

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-01 업적 목록과 판정 규칙 확정
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~7, FR-3의 100개 조건과 107개 보상을 고정하고 최초 공개 보상 19종을 유지한다.
  - Checklist:
    - [x] 서버 전용 목록과 공개 가능한 정보 분리, 팬덤 매핑과 등급·식별자 점검
    - [x] 업적별 미달·경계·충족, 연쇄 달성과 중복 없는 판정 검사
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-02 업적 기록과 원자적 보상 지급
  - Date: 2026-12-14
  - Acceptance:
    - AC-2·5·8, 진행·완료·보상 소유·알림을 일관되게 기록하며 오류 후 재처리해도 포인트와 장착이 유지된다.
  - Checklist:
    - [x] Drizzle 변경 생성과 격리 마이그레이션 성공·실패·재시도 확인
    - [x] 동일 계정 동시 처리, 다중 지급 롤백과 재시도, 이전 기록 제외 검증
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-03 정산·출석·수집 활동 연결
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~5, 정산과 지갑·상점 활동을 확정 순서대로 반영한다.
  - Checklist:
    - [x] 검증한 최고 강도 충돌과 출전·트랙·동액 풀·팬덤 장착 시점 연결
    - [x] 파산·구제·연속 기록·출석·수집과 취소 및 재정산 회귀 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-04 관중 반응과 관전 시간 집계
  - Date: 2026-12-14
  - Acceptance:
    - AC-6·9, 수락된 관중 활동만 집계하고 경기별 관전 구간의 합집합을 기준으로 판정한다.
  - Checklist:
    - [x] 응원·야유 개별 집계와 경기 결과 연계, 재전송 및 거절 검증
    - [x] 홈·숨김·중복 창·복귀·짧은 경기·연장 시간 검증
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-05 본인 업적 조회와 대표 업적 관리
  - Date: 2026-12-14
  - Acceptance:
    - AC-5·7·8, 본인 진행도와 전체 달성 비율을 조회하고 대표 업적 최대 세 개를 저장한다.
  - Checklist:
    - [x] 로그인 경계와 응답 분리, 미달성 히든 및 미출시 보상 노출 차단
    - [x] 대표 순서·교체·해제 및 알림 확인, 보관함 소유 장착과 판매 차단 검증
  - Docs:
    - docs:prd/authentication-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-06 보상 픽셀 아트와 업적 화면·프로필 연결
  - Date: 2026-12-14
  - Acceptance:
    - AC-1·7·8, 필터와 진행도, 대표 업적, 획득한 외형을 모바일과 데스크톱에서 사용할 수 있다.
  - Checklist:
    - [x] 추가 아바타 19종과 추가 칭호 69종을 상점·보관함·관중에 연결
    - [x] 계정 메뉴·프로필 진입, 키보드·터치·빈 상태·오류 및 잠금 확인
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-07 달성 알림과 전 과정 검증
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~9, 중복 없는 알림과 채널 설정을 확인하고 실제 경기부터 보관함과 프로필까지 검증한다.
  - Checklist:
    - [x] 효과음·동작 줄이기, 중복 탭·세션 교체와 재접속 검증
    - [x] 독립 DB와 브라우저 통합 시나리오, 전체 검사 및 테스트 자원 회수
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-08 주행 중 첫 화면 표시로 중간 입장과 복귀까지 관전 인정
  - Date: 2026-12-14
  - Acceptance:
    - AC-9 주행 중 처음 보이는 로그인 경기장을 중간 입장과 복귀까지 포함해 계정·경기당 1회 인정하며 관전 시간을 수집하지 않는다.
  - Checklist:
    - [x] 주기 보고·구간 저장과 불필요한 테이블 제거, 즉시 이탈·중간 입장·복귀·홈·숨김·취소·중복 창 검증
    - [x] 격리 DB와 브라우저에서 주행 중 첫 표시 시 단발 요청·중복 방지·관전 시간 미저장 및 반응 업적 회귀 확인
  - Docs:
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261213155138N6MB4N-achievement-rewards-09 업적 110개와 업적별 단일 보상으로 개편
  - Date: 2026-12-14
  - Acceptance:
    - AC-1·2·5·6·7·8·9 및 FR-3 기준으로 110개 업적마다 서로 다른 보상 1종만 지급하고 노출한다.
  - Checklist:
    - [x] 기존 복합 보상 7개 분리와 누적 목표 3개 추가, 기존 외형 107종 보존 및 칭호 3종 추가
    - [x] 조건 경계·연쇄 달성·재시도와 기존 소유 보호, 잠금 및 대표 선택·알림·상점 검증
    - [x] 프로필·업적·보관함·브라우저 3개 폭 및 목록 110행 검증, 전체 회귀 검사와 문서 갱신
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

## Repository Knowledge (완료 비차단)

- **Policy**: `.lee-spec-kit.json`의 `experimental.openwiki`에서 파생
- **Lifecycle**: Feature 완료는 OpenWiki를 기다리지 않습니다. `knowledge ci`가 만든 예약/수동 CI가 통합된 project revision에서 저장소 단위 Knowledge를 갱신하며, 상태는 해당 workflow 실행과 PR에서 별도 확인합니다.
- **Output**: 생성 Wiki와 OpenWiki 실행 metadata는 Feature 커밋·리뷰에 넣지 않습니다.

---

## 완료 조건

> ⚠️ 아래 항목은 **최종 확인 체크리스트**입니다. 실제로 확인/실행한 뒤에만 체크하세요.

- [x] 모든 태스크가 `[DONE]`이며, 각 태스크의 `Acceptance` 검증 및 `Checklist` 체크 완료 <!-- lee-spec-kit:completion:all-tasks -->
- [x] 테스트 실행 및 통과 (아래에 명령어/결과 기록) <!-- lee-spec-kit:completion:tests -->
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

2026-12-14 사용자가 업적 110개와 업적별 단일 보상(칭호 88종·아바타 22종)을 포함한 구현 결과 `22d02cc`를 A로 승인했다. 로컬 병합은 별도 승인 대상이다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-14 | PASS 통과 |
| `pnpm typecheck` | 2026-12-14 | PASS 통과 |
| `pnpm build` | 2026-12-14 | PASS 통과 |
| `pnpm build:race` | 2026-12-14 | PASS 통과 |
| `pnpm test:auth` | 2026-12-14 | PASS 7건 |
| `pnpm test:props` | 2026-12-14 | PASS 20건 |
| `pnpm test:race` | 2026-12-14 | PASS 225건 및 워커 8건 |
| `pnpm test:wallet` | 2026-12-14 | PASS 37건 |
| `pnpm test:betting` | 2026-12-14 | PASS 3건 |
| `pnpm exec tsx --conditions=react-server --test tests/achievement-*.test.ts tests/achievements.test.ts` | 2026-12-14 | PASS 40건, 지갑 검사와 일부 중복 |
| `pnpm test:achievements:db` | 2026-12-14 | PASS PG 17 격리 15건 |
| `pnpm test:collection:db` | 2026-12-14 | PASS 격리 8건 |
| `pnpm test:wallet:db` | 2026-12-14 | PASS 격리 12건 |
| `pnpm test:betting:db` | 2026-12-14 | PASS 격리 24건 |
| `pnpm db:migrate` | 2026-12-14 | PASS 이전 스키마 업그레이드 및 재실행, 활동과 보상 보존 |
| `git diff --check` | 2026-12-14 | PASS 통과 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-14 | PASS DOCS_TAXONOMY_OK |
| `Chrome + 임시 PG 17 + 로컬 경주 실행기` | 2026-12-14 | PASS 화면·알림·장애 복구·중간 입장 검증, decisions.md 증거 참조 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
<!-- lee-spec-kit:workflow-sync sha256:58b3e9fe3869b8fa3ef6b2c53b7d4dce5d69281f948a60533ee5592f7fffca99 -->
