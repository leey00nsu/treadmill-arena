# Tasks: arena-seat-view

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
- **브랜치**: `feat/261217084613XQAY3X-arena-seat-view`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261217084613XQAY3X-arena-seat-view/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 응원 배치·취소 간판·복구 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: e92ef9a71d08db8b20c30f7add9471fc571597b8
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 824f00f4bf5304de4d9ad2086c4050b8c42fc2b2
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

- [DONE][PRD-LIVE-MARQUEE] T-261217084613XQAY3X-arena-seat-view-01 전광판 기존 주문 전환과 30P·10초 송출
  - Date: 2026-12-17
  - Acceptance:
    - AC-1 · PRD-POINT-SPENDING, PRD-ACHIEVEMENTS · 구형 활성 주문은 경과를 보존해 한 번만 전환하고 대기·신규는 각 10초, 30P를 유지한다.
  - Checklist:
    - [x] 이전과 동시 요청·중단·재시작, 신청·취소·업적·게임 시계를 구현하고 문서 갱신
    - [x] 계약에 따른 격리 DB·API·UI·정적 검사 및 회귀 실행
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/local-dev-tools.md
    - docs:prd/runtime-deployment.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261217084613XQAY3X-arena-seat-view-02 실제 관중석 내 시점과 우승 후 복귀
  - Date: 2026-12-17
  - Acceptance:
    - AC-2 · PRD-LIVE-AUDIENCE · 실제 좌석의 시야 보정과 본인 표시 숨김, 우승 후 복귀 또는 수동 선택 우선을 지원한다.
  - Checklist:
    - [x] 좌석 소유·시점 전이·카메라와 UI·응원 투영을 연결하고 문서 갱신
    - [x] 전 좌석 단위 검사, 모바일·데스크톱 시야·복구·전환과 전체 회귀 실행
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261217084613XQAY3X-arena-seat-view-03 관중석 3열 69석과 내려다보는 내 시점
  - Date: 2026-12-17
  - Acceptance:
    - 중앙 33석과 양쪽 각 18석에서 트랙을 내려다보고 만석에서도 본인 자리를 유지한다. 71명에서 오른쪽 3열 6번 복귀 확인.
    - 정면과 내 시점에서 전광판, 계단, 조명과 관중이 자연스럽게 배치되고 레이서와 응원을 볼 수 있다. [검증 화면](artifacts/change-report.html#three)
  - Checklist:
    - [x] 세 구역의 배정, 3단 구조, 카메라와 가림 보정 및 문서 갱신
    - [x] 69석 투영, 70명 초과, 모바일과 데스크톱 실경기 및 회귀 확인
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261217084613XQAY3X-arena-seat-view-04 정면 카메라 C안과 전광판 구도 적용
  - Date: 2026-12-17
  - Acceptance:
    - 기본 트랙 정지 구도를 C안과 맞추고 3열 69석과 내 시점 유지
    - 정면 광고와 HUD, 낙하와 복귀, 홈 배경을 데스크톱과 모바일에서 확인. [화면 기록](artifacts/change-report.html#camera-c)
  - Checklist:
    - [x] 비대칭 투영과 전광판 위치 적용 및 기존 카메라 검사 갱신
    - [x] 두 크기의 투영 수치와 실제 경기 확인
  - Docs:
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
| `pnpm lint` | 2026-12-17 | PASS  |
| `pnpm typecheck` | 2026-12-17 | PASS  |
| `pnpm build` | 2026-12-17 | PASS 오프라인 |
| `pnpm test:auth` | 2026-12-17 | PASS 7 |
| `pnpm test:props` | 2026-12-17 | PASS 33 |
| `pnpm test:race` | 2026-12-17 | PASS 453 |
| `pnpm test:wallet` | 2026-12-17 | PASS 41 |
| `pnpm test:betting` | 2026-12-17 | PASS 6 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

세부 검증은 [결정 기록](decisions.md)과 [구현 화면](artifacts/change-report.html#actual)을 참조한다.

2026-12-17 · 전광판 30P·10초, 내 시점, 3열 69석 및 정면 C안의 [적용 화면](artifacts/change-report.html#camera-c)과 검증 결과를 공유했고 사용자가 A로 구현을 승인했다. 로컬 병합은 별도 승인 대상이다.
