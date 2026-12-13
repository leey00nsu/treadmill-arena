# Tasks: live-landing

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
- **브랜치**: `feat/261211113242FYEM5P-live-landing`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113242FYEM5P-live-landing/artifacts/review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 홈 복귀 인증 재확인과 장애 대응 문서
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: f97ffcf9e7057f014eb96e159c6c30baf518c04a
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 977ec8d1de69abf3feb59fcefd63b57014c7caa0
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
    - (`docs:<path>` 또는 `project:<path>` 대상을 사용하거나 이 섹션을 생략)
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

- [DONE][PRD-ARCH-REPLAY] T-261211113242FYEM5P-live-landing-01 홈과 경기장의 관전 연결·시계 공유 및 응원 분리
  - Date: 2026-12-13
  - Acceptance:
    - AC-2~5·7의 중계 수명과 구제 경계를 보장한다.
  - Checklist:
    - [x] 중복 연결과 응원 처리를 분리하고 기존 경기장 동작을 유지한다.
    - [x] 계획 01의 중계·격리 DB·공통 검사를 실행하고 운영 문서에 반영한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-LANDING] T-261211113242FYEM5P-live-landing-02 실시간 3D 랜딩과 로그인·경기장 입장 연결
  - Date: 2026-12-13
  - Acceptance:
    - AC-1~7의 실제 중계와 공개 입장, 로그인 복귀 및 장애 대응을 양쪽 화면에서 확인한다.
  - Checklist:
    - [x] 승인한 시안과 픽셀 디자인 규칙에 맞춰 홈·단계별 배경·지표·게임 방법과 인증 동작을 연결한다.
    - [x] 계획 02의 브라우저 및 공통 검증을 수행하고 PRD·인증·디자인 문서를 갱신한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/authentication-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-LANDING] T-261211113242FYEM5P-live-landing-03 경기장 헤더·픽셀 패널 통일과 홈 배경 블러·왕관 로고 확대
  - Date: 2026-12-13
  - Acceptance:
    - [실측 및 화면 검증](./decisions.md#홈-ui-수정-검증-ac-810) 완료. AC-8~10에 따라 헤더·패널을 통일하고 기존 하단 지표 순서를 유지하며 배경 전체 블러와 중앙 로고 확대를 적용한다.
  - Checklist:
    - [x] 공용 헤더를 재사용하고 홈 상단 중계 바 없이 입장 버튼 위에 지표를 유지한다. 상하 감광을 제거하고 배경만 흐리며 확대된 로고와 조작부를 선명하게 유지한다.
    - [x] 설정·계정·공개 입장과 모바일 배치, 기존 경기장 회귀를 검증하고 디자인 시스템·PRD·인증 안내를 동기화한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/authentication-overview.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-LANDING] T-261211113242FYEM5P-live-landing-04 홈·경기장 공용 메뉴와 랜딩 순차 등장 애니메이션
  - Date: 2026-12-13
  - Acceptance:
    - AC-11·12에 따라 양쪽 헤더에서 이동할 수 있고 홈의 로고·인원·LIVE·입장 버튼이 순서대로 등장한다.
  - Checklist:
    - [x] 공용 메뉴와 현재 위치 표시, 모바일 배치, 키보드 이동을 확인한다.
    - [x] 첫 등장, 동작 줄이기, 실시간 갱신과 재연결에서의 동작을 검증하고 문서를 맞춘다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-LANDING] T-261211113242FYEM5P-live-landing-05 홈 새로고침 시 준비 문구 깜빡임 제거와 첫 프레임 페이드인
  - Date: 2026-12-13
  - Acceptance:
    - AC-13에 따라 새로고침 중 준비 문구가 번쩍이지 않고 첫 유효 프레임부터 배경만 한 번 부드럽게 나타난다.
  - Checklist:
    - [x] 초기 연결·장면 준비 중 임시 문구와 레이아웃 이동을 제거하고 대기·오류 안내는 유지한다.
    - [x] 빠른 새로고침, 지연된 중계·모델, 동작 줄이기, 기존 전경과 입장 동작을 브라우저에서 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

## Knowledge Publication

- **Policy**: `.lee-spec-kit.json`의 `experimental.openwiki`에서 파생
- **Lifecycle**: local은 통합 검증 후 cleanup 전에 `knowledge publish`를 실행합니다. GitHub는 `knowledge ci`로 별도 준비한 기준 브랜치 push CI를 사용합니다. local completion strategy가 `none`이면 자동 발행하지 않습니다.
- **Receipt**: 반환된 게시 artifact 안에 저장합니다. 생성 Wiki와 receipt를 Feature 커밋·리뷰에 넣지 않습니다.

---

## 완료 조건

> ⚠️ 아래 항목은 **최종 확인 체크리스트**입니다. 실제로 확인/실행한 뒤에만 체크하세요.

- [x] 모든 태스크가 `[DONE]`이며, 각 태스크의 `Acceptance` 검증 및 `Checklist` 체크 완료 <!-- lee-spec-kit:completion:all-tasks -->
- [x] 테스트 실행 및 통과 (아래에 명령어/결과 기록) <!-- lee-spec-kit:completion:tests -->
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-13 | PASS 통과 |
| `pnpm typecheck` | 2026-12-13 | PASS 통과 |
| `pnpm build` | 2026-12-13 | PASS 통과 |
| `pnpm test:auth` | 2026-12-13 | PASS 2건 |
| `pnpm test:props` | 2026-12-13 | PASS 17건 |
| `pnpm test:race` | 2026-12-13 | PASS 123건 |
| `pnpm test:wallet` | 2026-12-13 | PASS 4건 |
| `pnpm test:betting` | 2026-12-13 | PASS 3건 |
| `pnpm test:wallet:db` | 2026-12-13 | PASS 12건 |
| `pnpm test:betting:db` | 2026-12-13 | PASS 23건 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts` | 2026-12-13 | PASS 9건 |
| `git diff --check` | 2026-12-13 | PASS 통과 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-13 | PASS 위반 없음 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:f7ff3b997a54cad439786242412deb33e036f352757adca62ec56560210e9073 -->
