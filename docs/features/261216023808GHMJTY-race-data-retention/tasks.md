# Tasks: race-data-retention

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
- **브랜치**: `feat/261216023808GHMJTY-race-data-retention`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261216023808GHMJTY-race-data-retention/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 정산 일치·파일 작업 격리·임시 경로·측정 근거 보강
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 998f9c56e4d6a64e8ff0215993422c578bea55a1
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 5860130fda49339eaa7b36c8c1aa8f466e5bcc98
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

[보관 정책 비교 초안](artifacts/change-report.html)

> 아래에 태스크를 추가하세요. **최소 1개가 필요**합니다.
> 태스크는 하나의 순차 리스트로 유지하고, 위에서 아래 순서 자체를 실행 우선순위로 취급하세요.
> 새 태스크 append에는 `npx lee-spec-kit task add <feature-ref> --title "..." --ref NON-PRD --acceptance "..." --check "..." --doc "docs:prd/system-architecture.md"` 사용을 우선하세요.
> 새 태스크는 마지막 기존 태스크 아래에 완전한 태스크 블록으로 추가하세요. `PRD-FR-001`이나 `PRD-SCOPE-V1-DESKTOP-EDITOR`처럼 이미 정의된 PRD key를 사용하거나, 내부 작업이면 `[NON-PRD]`를 사용합니다.
> placeholder 상태의 `Acceptance` / `Checklist`를 그대로 두지 마세요. 구체 항목이 아니면 구현을 시작하지 않습니다.
> 수동 편집이 필요하면 현재 태스크 근처가 아니라 `태스크 목록`의 마지막 기존 태스크 block 아래에만 append 하세요.

---

- [DONE][PRD-RACE-CYCLE] T-261216023808GHMJTY-race-data-retention-01 경기 상세 자동 경량화와 업적 근거 보존 및 리플레이 조회 개선
  - Date: 2026-12-16
  - Acceptance:
    - AC-1~5·7. 확정 후 168시간·처리 후 720시간과 파일 24시간 경계를 지키고 기존 내역과 권리를 보존한다.
  - Checklist:
    - [x] 사전 기준선과 적용 후 동일 조건의 저장량·조회·경기 간섭 측정 원본을 확보한다.
    - [x] DB 제약·마이그레이션·보호 사유·공정한 재시도·인계·전적과 업적 중복·파일 정책을 검증한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261216023808GHMJTY-race-data-retention-02 관리자 저장량 및 자동 정리 결과 조회
  - Date: 2026-12-16
  - Acceptance:
    - AC-6·7. 관리자만 읽기 전용 집계와 최근 정리 상태, 실패·미측정 구분을 확인한다.
  - Checklist:
    - [x] 비관리자와 권한 회수·DB 불변·실측 용량과 대상 건수를 대조한다.
    - [x] 데스크톱과 모바일에서 정상·오류·미측정과 기존 관리자 기능을 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261216023808GHMJTY-race-data-retention-03 테스트 환경 전용 일회성 초기화 절차 및 격리 리허설
  - Date: 2026-12-16
  - Acceptance:
    - AC-8. 식별한 테스트 환경에서만 1회 실행할 도구를 격리 검증한다. 실제 초기화는 이번 배포 시 별도로 실행한다.
  - Checklist:
    - [x] 계정·세션·게임·파일 초기화, 1라운드 재개와 기본값·배포 상태 보존을 검증한다.
    - [x] 오인 대상·중복·중단·재시도·재배포와 신규 데이터 보호를 확인한다.
  - Docs:
    - docs:prd/runtime-deployment.md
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

2026-12-16 사용자가 A로 43b7db0까지의 자동 정리·관리자 조회·단발 초기화 도구 구현과 검증 결과를 승인했다. main 스쿼시 병합은 별도 승인 대상이며 실제 테스트 서버 초기화는 배포 시점에만 실행한다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-16 | 전체 통과 |
| `pnpm typecheck` | 2026-12-16 | 통과 |
| `pnpm build` | 2026-12-16 | 통과, Edge Runtime 경고 7건 |
| `pnpm build:race` | 2026-12-16 | 통과 |
| `pnpm db:generate` | 2026-12-16 | 0025 생성 |
| `pnpm db:migrate` | 2026-12-16 | 빈 DB, 실패 롤백과 재적용 확인 |
| `pnpm test:race` | 2026-12-16 | 369+9 통과 |
| `pnpm test:achievements:db` | 2026-12-16 | 27 통과 |
| `pnpm test:betting:db` | 2026-12-16 | 25 통과 |
| `git diff --check` | 2026-12-16 | 통과 |
| `임시 Playwright` | 2026-12-16 | 관리자 1280·390 및 권한·미측정·실패 확인 |
| `격리 성능 측정` | 2026-12-16 | decisions.md D001 참조 |
| `pnpm exec tsx --conditions=react-server --test tests/retention-db.test.ts` | 2026-12-16 | 5 통과 |
| `pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts` | 2026-12-16 | 5 통과 |
| `pnpm exec tsx --conditions=react-server --test tests/rankings-db.test.ts` | 2026-12-16 | 5 통과 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-api.test.ts` | 2026-12-16 | 8 통과 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-db.test.ts` | 2026-12-16 | 14 통과 |
| `pnpm exec tsx --conditions=react-server --test tests/retention-reset.test.ts` | 2026-12-16 | 1 통과 |
| `pnpm exec tsx --test tests/race-publication.test.ts` | 2026-12-16 | 검수 보완 후 23건 통과 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
<!-- lee-spec-kit:workflow-sync sha256:319be1d6231d820d2f49763cf059dd00042f881efb4001fd546a10fe0fd6e8c3 -->
