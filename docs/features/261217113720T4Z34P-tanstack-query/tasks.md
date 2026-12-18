# Tasks: tanstack-query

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
- **브랜치**: `feat/261217113720T4Z34P-tanstack-query`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261217113720T4Z34P-tanstack-query/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 지갑 복구·내역 이동·기간 경계·보상 갱신
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: f982ee0f541e8555ec3847b5ef449d1c234f6b1f
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 4986285b1ebb3e48847ce4a712770d37267df5b5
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

- [DONE][PRD-ARCH-STACK] T-261217113720T4Z34P-tanstack-query-01 브라우저 QueryClient와 세션 격리 기반
  - Date: 2026-12-17
  - Acceptance:
    - AC-1·3 동일 조회는 공유하고 세션 세대·권한·조건 변경과 구독 취소를 격리한다
  - Checklist:
    - [x] TanStack Query 설치, 루트 공급자와 요청 키·취소·세션 폐기 정책 연결
    - [x] race-query-client.test.ts와 인증·루트 진입 검사
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-PROFILE] T-261217113720T4Z34P-tanstack-query-02 계정·프로필·지갑·상점·업적·랭킹 요청 전환
  - Date: 2026-12-17
  - Acceptance:
    - AC-1·3 프로필·헤더 및 내역 조회를 공유하고 포인트·장착·업적·랭킹 변경과 세션 교체를 반영한다
  - Checklist:
    - [x] 일반 화면과 알림의 조회·변경·커서 및 갱신 경로 이전
    - [x] 인증·지갑·랭킹·다중 탭, 오류 후 재시도와 지연 응답 확인
  - Docs:
    - docs:prd/authentication-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-BETTING] T-261217113720T4Z34P-tanstack-query-03 베팅 조회 간격과 영수증 복구 전환
  - Date: 2026-12-17
  - Acceptance:
    - AC-2 대기 중 5초, 마지막 10초와 미확정 거래 2초를 구분하고 중복 차감을 막는다
  - Checklist:
    - [x] 베팅 내역과 지갑 동기화, 단일 조회 예약, 티켓과 영수증의 독립 복구 유지
    - [x] race-query-betting.test.ts, 다른 기기와 응답 유실, 가상 시계 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-ENGAGEMENT] T-261217113720T4Z34P-tanstack-query-04 경기장 응원·전광판·관중·관전 기록 전환
  - Date: 2026-12-17
  - Acceptance:
    - AC-2·3 경기장 JSON 요청을 전환하고 SSE 연결·복구, 유료 반응과 광고 중복 방지를 보존한다
  - Checklist:
    - [x] 관중 이름표·관전 기록·일반 반응·황금 확성기·광고 조회와 변경 연결
    - [x] 영수증 재확인, 반응 중복 방지와 SSE 재접속 검사
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261217113720T4Z34P-tanstack-query-05 관리자·개발 도구 전환과 전체 호출 경로 검증
  - Date: 2026-12-17
  - Acceptance:
    - AC-1·2·3 관리자 권한 회수, 개발 도구 시계와 계정 전환 및 전체 요청 경계를 확인한다
  - Checklist:
    - [x] 관리자와 로컬 도구의 조회·변경 전환 및 일반 요청 누락 검사
    - [x] 권한 거절·개발 도구 격리·시계 이동·기능 통합 검사와 성능 측정 준비
  - Docs:
    - docs:prd/local-dev-tools.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-STACK] T-261217113720T4Z34P-tanstack-query-06 일반 화면의 선언적 Query Hook 전환
  - Date: 2026-12-18
  - Acceptance:
    - AC-4 계정 확인 뒤 일반 화면에서 useQuery와 useMutation을 사용하고 UI와 복구 동작을 유지한다
  - Checklist:
    - [x] 프로필·내역·상점·업적·랭킹 조회 및 변경의 요청 정의와 React 구독을 분리하고 중복 원격 상태 제거
    - [x] 변경 중 중복 제출·계정 전환·페이지 및 필터 전환·오류 재시도 검증
  - Docs:
    - docs:prd/authentication-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-STACK] T-261217113720T4Z34P-tanstack-query-07 리소스별 메모리 캐시와 변경 후 갱신
  - Date: 2026-12-18
  - Acceptance:
    - AC-5 같은 세션의 재방문은 유효한 조회를 재사용하고 거래·권한 확인과 시계 경계를 보존한다
  - Checklist:
    - [x] 조회 키와 수명 정의, 응답 직접 반영 및 관련 키 무효화, 탭 간 변경과 게임 시간 이동 반영
    - [x] 실제 QueryClient로 수명·세션·변경 경계 및 관리자 권한 검증
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/local-dev-tools.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-STACK] T-261217113720T4Z34P-tanstack-query-08 재방문 성능과 계정·거래 통합 검증
  - Date: 2026-12-18
  - Acceptance:
    - AC-6 동일 조건 재방문에서 불필요한 조회 감소를 측정하고 거래와 세션 정확성을 검증한다
  - Checklist:
    - [x] 브라우저 재방문·탭 동기화·거래 유실·시계 이동·권한 회수 통합 검사 및 확인된 회귀 수정
    - [x] 전체 자동 검사와 측정 근거 전달, 주 에이전트가 전후 원본·ADR·비교표 갱신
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
  - 2026-12-18 사용자가 TanStack Query 변경 전후 보고서 공유 후 A로 구현 결과를 승인했다. 로컬 병합은 별도 승인을 거친다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-18 | PASS 측정기 ESM 전환 후 통과 |
| `pnpm typecheck` | 2026-12-18 | PASS  |
| `pnpm build` | 2026-12-18 | PASS 오프라인 DB, 기존 Edge 경고 |
| `pnpm test:auth` | 2026-12-18 | PASS 7 |
| `pnpm test:props` | 2026-12-18 | PASS 33 |
| `pnpm test:race` | 2026-12-18 | PASS 462 + 워커 9 |
| `pnpm test:wallet` | 2026-12-18 | PASS 41 |
| `pnpm test:betting` | 2026-12-18 | PASS 6 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
