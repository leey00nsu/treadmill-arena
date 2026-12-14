# Tasks: live-marquee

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
- **브랜치**: `feat/261214024310V8JKTK-live-marquee`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261214024310V8JKTK-live-marquee/decisions.md
- **Feature 리뷰 Decision**: decision: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 5cce75d6af9d6c40dba043eb08de8c0a72491aef
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 87bff89dd40faeb9393388173bad1fc42826d15d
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

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-01 시간제 광고 주문 원장과 송출 복구 및 완료 업적
  - Date: 2026-12-14
  - Acceptance:
    - AC-2~8 접수·차감·취소·환급·송출·업적의 원자성과 장애 복구
  - Checklist:
    - [x] 검토 저장 스키마 포함 마이그레이션과 격리 DB 경합·실패 검증
    - [x] 상시 워커와 10회 방송국 사장 보상 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-02 전광판 신청 API와 GPT 검토 및 계정별 호출 제한
  - Date: 2026-12-14
  - Acceptance:
    - AC-1·2·7~13 승인 신청만 주문 확정, 권한·계정 범위와 검토 한도 보장
  - Checklist:
    - [x] 서버 환경 설정과 문구 검토·캐시·동시 호출 검사
    - [x] 공개 및 내 주문 조회·구매·취소 API와 실패 원복 검사
  - Docs:
    - project:.env.example
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-03 상점 예약 관리와 실시간 경기장 전광판 표시
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~13 상점 미리보기·결제·취소, 실제 광고 구간 동기화와 기본 간판 복원
  - Checklist:
    - [x] 픽셀 상점 입력·한도·실패·주문 상태 및 반응형 화면 검증
    - [x] 기존 SSE 연동과 간판 가독성·복원, 공용 문서 동기화
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-04 경기장 하단 응원과 전광판 광고 탭 통합
  - Date: 2026-12-14
  - Acceptance:
    - AC-14 경기장 하단의 응원과 전광판 광고 탭에서 응원 및 광고 신청·취소를 관전 중 이용한다
    - AC-15 두 화면에서 AI 검토 안내와 실제 제한 시점별 메시지를 표시한다
  - Checklist:
    - [x] 평소 한도·재사용 안내 제거와 분당·일일·자정 경계 검증
    - [x] 데스크톱 및 모바일 응원 영역 탭 전환과 관전 연속성 검증
    - [x] 기존 상점 신청·취소 및 지갑 동기화 회귀 검증
    - [x] 상점의 업적 조건 유지와 경기장 내 숨김, 장착 칭호 보존, 공용 디자인 문서 및 기존 픽셀 탭 영향 확인
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-05 기본 전광판 통일과 응원 문구 오탐 완화
  - Date: 2026-12-14
  - Acceptance:
    - AC-16 기본 Treadmill Arena와 광고가 동일한 전광판에서 전환된다
    - AC-17 반복·자모·오타·이름 응원을 허용하고 명확한 반려 사유를 구분한다
  - Checklist:
    - [x] 기본·광고·종료·재접속 및 대기 화면 일관성과 모바일 가독성 검증
    - [x] 공용 선검사와 AI 지침 및 정책 버전 갱신, 입력 예시와 20자 우선순위 확인
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261214024310V8JKTK-live-marquee-06 전광판 광고 시작 시 C2 팡파르 한 번 재생
  - Date: 2026-12-14
  - Acceptance:
    - AC-18 경기장에서 새 광고 송출마다 선택한 C2만 한 번 재생하며 중간 접속과 복구는 조용히 유지
  - Checklist:
    - [x] 기존 효과음 채널과 전체 무음 적용, 동일 문구 연속 송출·중복 이벤트·홈 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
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
  - 2026-12-14 사용자 A 답변으로 C2 시작음과 검수 보완을 포함한 시간제 전광판 구현을 승인했다. 로컬 squash 병합 승인은 별도 단계다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-14 | PASS  |
| `pnpm typecheck` | 2026-12-14 | PASS  |
| `pnpm build` | 2026-12-14 | PASS  |
| `pnpm test:auth` | 2026-12-14 | PASS 7 |
| `pnpm test:props` | 2026-12-14 | PASS 20 |
| `pnpm test:race` | 2026-12-14 | PASS 285 (워커 포함) |
| `pnpm test:wallet` | 2026-12-14 | PASS 39 |
| `pnpm test:betting` | 2026-12-14 | PASS 3 |
| `pnpm test:achievements:db` | 2026-12-14 | PASS 21 |
| `pnpm test:collection:db` | 2026-12-14 | PASS 8 |
| `pnpm test:wallet:db` | 2026-12-14 | PASS 12 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-{api,clock,moderation,shop}.test.ts` | 2026-12-14 | PASS 26 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-review-db.test.ts` | 2026-12-14 | PASS 12 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-db.test.ts` | 2026-12-14 | PASS 9 |
| `pnpm exec tsx --conditions=react-server --test tests/achievement-*.test.ts tests/achievements.test.ts` | 2026-12-14 | PASS 42 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-14 | PASS  |
| `git diff --check` | 2026-12-14 | PASS  |
| `pnpm db:migrate` | 2026-12-14 | PASS 격리 PostgreSQL 17 실패 롤백·재시도·재실행 |
| `Chrome /shop → /arena` | 2026-12-14 | PASS 320·390·1440px 탭·지연 결제·자정 전환 및 HTTP 모의 검토, decisions.md 참조 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
<!-- lee-spec-kit:workflow-sync sha256:3bc58dfc8e54a0fcf1238a7d19a8be04ca87c059219bad30e3de8a27fb5bdce6 -->
