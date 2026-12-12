# Tasks: race-lifecycle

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
- **브랜치**: `feat/261211113245AVRQR6-race-lifecycle`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113245AVRQR6-race-lifecycle/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 재시도 잔여 시간 계산, HEAD 요청의 구독 정리, 운영 문서의 경기 주기 설명 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 15398710a5ade09282ffa80d9d246214bc03479b
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 1a0348e0c45b076869008fe503dc1ea2de59f800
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

- [DONE][PRD-RACE-CYCLE] T-261211113245AVRQR6-race-lifecycle-01 라운드 편성·시도·종료를 저장하고 프롭 전적에 한 번 반영
  - Date: 2026-12-12
  - Acceptance:
    - FR-1·3·5 / AC-1·4. PostgreSQL에서 출전 정보와 입력이 고정되고 여러 실행자와 재시작에도 한 번만 편성·확정된다. 후보 부족 시 대기한다.
    - FR-2·5 / AC-5. 마감 시각과 시도 만료를 지키며 늦은 채택과 취소 번복을 막는다. 확정 전적과 취소 환불 대상을 분리한다.
    - 두 연결의 경합, 7→8→10종·5개 트랙 편성, 입력 고정, 확정 도중 오류·재실행, 6경기 전적·취소 제외를 격리 PostgreSQL 17.12에서 확인했다.
  - Checklist:
    - [x] Drizzle 스키마·제약과 생성 마이그레이션, 편성 및 시도 권한·기한, 외부 결과 채택과 복구 전이를 구현한다.
    - [x] 완료·취소 계약과 통산 및 최근 5경기 조회를 연결하고 PRD·카탈로그 문서를 갱신한다.
    - [x] 계획의 01 경계 회귀 검사와 격리 DB 검증을 수행한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/prop-catalog-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113245AVRQR6-race-lifecycle-02 서버 게임 루프와 시한이 있는 리플레이 게시 연결
  - Date: 2026-12-12
  - Acceptance:
    - FR-1~3·5 / AC-1·2·5. 관전자 없이 연속 진행한다. 동일 출전 순서와 종료 틱의 v1 Gzip·낙하 JSON을 공개 경로에서 읽을 수 있어야 출발한다.
    - 마감 기준 최대 15초와 재시도 한 번을 지키며 부분 게시·지연·오류에도 취소 또는 완료 한 건만 남는다.
    - PostgreSQL 17과 로컬 S3rver에서 관전자 없이 두 경기 연속 완료 후 세 번째 편성을 확인했다. 단계별 재기동, 게시 시한·손상 및 오류 로그 검증을 통과했다.
  - Checklist:
    - [x] Node 실행 진입점, 워커와 S3 호환 업로드·공개 읽기 검증, 환경 설정 예시를 추가한다.
    - [x] 시도별 절대 기한과 종료·재시작을 처리하고 계획의 02 회귀 검사와 로컬 게시·재시작·로그 검증을 수행한다.
    - [x] 실행 방법·설정·복구 절차를 공용 개요에 작성한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261211113245AVRQR6-race-lifecycle-03 공개 현재 경기 조회와 SSE 중계·재연결
  - Date: 2026-12-12
  - Acceptance:
    - FR-1~5 / AC-1~5. 최초 조회와 SSE가 같은 서버 시각 기준으로 최신 경기를 제공하며 접수 마감·게시·종료 공개 경계를 지킨다.
    - 비로그인 두 연결, 연장과 라운드 변경을 넘긴 재접속, DB 오류와 종료에서 중복·역행·구독 누수와 비공개 정보 노출이 없다.
    - 독립 현재 조회와 SSE 두 개에서 공개 단계, 마감·게시와 연장·결과, 다음 경기 재연결 및 단절 후 조회 중단을 확인했다.
  - Checklist:
    - [x] Next.js 현재 상태와 SSE 경로, 공개 필드 변환·변경 순서·종료 정리를 구현한다.
    - [x] 계획의 03 회귀 검사 및 HTTP·SSE 사전 수신·장애·로그 통합 검증을 수행한다.
    - [x] 공용 개요에 스냅샷·중계·오류와 재접속 사용 예시를 추가한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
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

- 2026-12-12 · 사용자가 구현 승인 단계에서 `A`로 자동 경주 사이클 및 검수 후 보완 결과(48807b3)를 승인했다. 로컬 병합은 별도 승인 대상이다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-12 | PASS |
| `pnpm typecheck` | 2026-12-12 | PASS |
| `pnpm build` | 2026-12-12 | PASS · Next.js 및 실행기 |
| `pnpm test:auth` | 2026-12-12 | PASS · 2개 |
| `pnpm test:props` | 2026-12-12 | PASS · 17개 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-12 | PASS |
| `pnpm test:race` | 2026-12-12 | PASS · 60개 |
| `pnpm db:migrate` | 2026-12-12 | PASS · 격리 DB 재적용과 충돌 복구 |
| `pnpm db:seed:props` | 2026-12-12 | PASS · 기본 12종 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:95ad7610a4e8f6448c5da1116449930315b97610a63b98759c1981ccf265f2e4 -->
