# Tasks: always-on-runtime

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
- **브랜치**: `feat/261211113242WVQBLW-always-on-runtime`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113242WVQBLW-always-on-runtime/decisions.md
- **Feature 리뷰 Decision**: decision: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 75a1351901663410d92c93df5889cd8674588f5d
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: bae06ee8b981197df1057004f34ce685e12c5191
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

- [DONE][PRD-ARCH-REPLAY] T-261211113242WVQBLW-always-on-runtime-01 영구 볼륨 게시와 재생 파일 수명 관리
  - Date: 2026-12-14
  - Acceptance:
    - AC-2. 외부 S3 없이 검증된 파일을 읽고 24시간이 지난 종료 경기만 정리한다.
  - Checklist:
    - [x] 파일 게시·제공·정리, 기존 S3 호환과 원장 보존 검사
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-02 DB 배포 상태와 경기 편성·정산 경계
  - Date: 2026-12-14
  - Acceptance:
    - AC-3/5/7. 재시작과 경합에서도 정산 및 결과 표시를 마치기 전 교체되지 않는다.
  - Checklist:
    - [x] Drizzle 마이그레이션, 전이·만료·중복 방지와 격리 DB 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-03 런타임 준비 확인과 배포 제어
  - Date: 2026-12-14
  - Acceptance:
    - AC-3/7/8. 웹·실행기·저장소 이상과 중단을 구별하며 복구 후 한 번만 재개한다.
  - Checklist:
    - [x] 준비 확인, 배포 요청과 송출 중단·복구, 운영 기록 검사
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-04 업데이트 안내와 관전 재연결
  - Date: 2026-12-14
  - Acceptance:
    - AC-4/6. 홈·경기장이 현재 결과를 유지하고 자동 재연결하며 베팅을 재전송하지 않는다.
  - Checklist:
    - [x] SSE와 재접속 상태, 픽셀 안내, 수동 재시도 및 중복 갱신 검사
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-05 운영 이미지와 Coolify Compose 구성
  - Date: 2026-12-14
  - Acceptance:
    - AC-1/2/4. 별도 PostgreSQL 17과 영구 볼륨을 사용해 두 경기를 진행한다.
  - Checklist:
    - [x] 비밀값 없는 빌드, 마이그레이션·시드·기동 순서 및 프록시 확인
  - Docs:
    - docs:agents/constitution.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-06 버전 고정 자동 배포와 실패 복구
  - Date: 2026-12-14
  - Acceptance:
    - AC-5/7/8. 빌드 실패 시 현행 유지, 중복 배포 차단과 이전 버전 복귀가 가능하다.
  - Checklist:
    - [x] Actions, Coolify 연동, 최초 설치·독립 관리 작업을 통한 복구와 운영 절차를 로컬 대역으로 검사
  - Docs:
    - docs:prd/runtime-deployment.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113242WVQBLW-always-on-runtime-07 두 버전 통합 복구와 관전 검증
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~8. 격리 Compose 환경에서 최초 설치, 교체·장애·복구와 데이터 보존을 재현한다.
  - Checklist:
    - [x] 반복 실행 가능한 격리 통합 검사와 수동 브라우저 확인, 테스트 자원 정리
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
  - 2026-12-14 구현 결과와 화면 비교, 검증 결과를 공유하고 사용자 A로 구현 승인을 받았다. 로컬 검증 후 main 스쿼시 병합은 별도 승인한다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-14 | PASS  |
| `pnpm typecheck` | 2026-12-14 | PASS  |
| `pnpm build` | 2026-12-14 | PASS DB 없이 성공, Edge의 Node API 경고 7건 |
| `pnpm test:auth` | 2026-12-14 | PASS 7 |
| `pnpm test:props` | 2026-12-14 | PASS 20 |
| `pnpm test:race` | 2026-12-14 | PASS 314 |
| `pnpm test:wallet` | 2026-12-14 | PASS 39 |
| `pnpm test:betting` | 2026-12-14 | PASS 3 |
| `pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts` | 2026-12-14 | PASS 3 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-db.test.ts` | 2026-12-14 | PASS 13 |
| `pnpm exec tsx --conditions=react-server --test tests/achievements-db.test.ts` | 2026-12-14 | PASS 22 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-db.test.ts` | 2026-12-14 | PASS 9 |
| `pnpm exec tsx --conditions=react-server --test tests/betting-db.test.ts` | 2026-12-14 | PASS 24 |
| `pnpm exec tsx --conditions=react-server --test tests/wallet-db.test.ts` | 2026-12-14 | PASS 12 |
| `node scripts/runtime/verify.mjs` | 2026-12-14 | PASS 로컬 두 버전과 Chrome 네 탭, [실측 화면](artifacts/change-report.html#verified) |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
<!-- lee-spec-kit:workflow-sync sha256:db8ef2bbc099f455f6a1460018a73f7af6b3d0aa28e4b28c52f1cb848dbbaaeb -->
