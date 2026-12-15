# Tasks: arena-round-transition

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
- **브랜치**: `feat/261215051338U8ALPV-arena-round-transition`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261215051338U8ALPV-arena-round-transition/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 편성 중 전광판, 취소 화면과 근거 링크 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 4fbe440201cef447a563b9393d978da60f65f43a
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 5f5b4cdc54af43ded3f5ba8f769a0dddfea2a017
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

- [DONE][PRD-PROP-CATALOG] T-261215051338U8ALPV-arena-round-transition-01 기준선 측정과 페이지별 레이서 모델 재사용
  - Date: 2026-12-15
  - Acceptance:
    - AC-5. 최초 출전자 우선, 준비된 모델 재요청·파싱 0회, 실패 후 재시도와 페이지 종료 회수
  - Checklist:
    - [x] 변경 전 두 화면·두 크기에서 계획의 동일 조건 기준선을 수집하고 메인에 원본 전달
    - [x] 로드·파싱 공유, 순차 예열, 취소와 해제 소유권을 구현하고 cache 테스트, lint 및 typecheck 실행
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-LANDING] T-261215051338U8ALPV-arena-round-transition-02 홈과 경기장의 무대 유지 및 경기별 상태 교체
  - Date: 2026-12-15
  - Acceptance:
    - AC-1~6. 두 화면에서 정상 전환 시 준비 문구·빈 프레임·렌더러 재생성 없이 현재 명단과 베팅을 일치시키고 실제 장애와 취소 안내 유지
  - Checklist:
    - [x] 페이지와 경기 수명 분리, 늦은 응답 차단, 관중·전광판·홈 블러와 무음 유지, 과거 개인 상태와 효과 초기화
    - [x] 두 화면에서 전환·장애·재시도와 중계 구독 수 검증, transition 테스트, lint 및 typecheck 실행
    - [x] 홈과 경기장 PRD 및 공개 관전 구조 설명 동기화
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261215051338U8ALPV-arena-round-transition-03 중력 낙하·반동·출발 연결 및 반복 전환 검증
  - Date: 2026-12-15
  - Acceptance:
    - AC-2~4. 경사·탄성을 반영한 입장과 정면 복귀, 즉시 베팅, 중도 합류와 동작 줄이기, 서버 첫 자세 일치
    - AC-1~6. 반복 전환과 장애 복구의 전후 계측 및 기존 중계 회귀 확인
  - Checklist:
    - [x] 두 화면에서 물리 낙하와 출발 보간, 이름표를 연동하고 PRD와 공개 관전 구조에 반영
    - [x] entrance 테스트와 lint, typecheck, test:race, test:racers, build 실행
    - [x] 계획의 화면 검증과 전후 비교를 수행하고 재현 자료·원시 표본·부작용을 메인에 전달
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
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

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| pnpm exec tsx --test tests/race-arena-cache.test.ts | 2026-12-15 | PASS 5 |
| pnpm lint | 2026-12-15 | PASS |
| pnpm typecheck | 2026-12-15 | PASS |
| pnpm build | 2026-12-15 | PASS 기존 Edge Runtime 경고 |
| Chrome priority 및 smoke | 2026-12-15 | PASS [T01 결과](artifacts/performance/t01-summary.json) |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
| pnpm exec tsx --test tests/race-arena-transition.test.ts | 2026-12-15 | PASS |
| Chrome 전환 및 복구 | 2026-12-15 | PASS [T02 결과](artifacts/performance/t02-summary.json) |
| pnpm exec tsx --test tests/race-arena-entrance.test.ts | 2026-12-15 | PASS 6 |
| pnpm test:race | 2026-12-15 | PASS 315+8 |
| pnpm test:racers | 2026-12-15 | PASS 20 |
| 로컬 Chrome 성능 및 동작 비교 | 2026-12-15 | PASS [실측과 제약](decisions.md#performance-evidence) · [영상](artifacts/change-report.html) |
| Chrome review.cjs full | 2026-12-15 | PASS [광고 및 취소 경계](artifacts/performance/final/review.log) |
<!-- lee-spec-kit:workflow-sync sha256:7f8371c0ee45475127cd6dc95ef507bfe085f6ee99ff5e837dfe83d602490933 -->
