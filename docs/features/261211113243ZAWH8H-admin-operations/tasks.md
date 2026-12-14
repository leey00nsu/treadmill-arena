# Tasks: admin-operations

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
- **브랜치**: `feat/261211113243ZAWH8H-admin-operations`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113243ZAWH8H-admin-operations/decisions.md
- **Feature 리뷰 Decision**: decision: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 2bc8b53cabbeadaef21ebde22f2df0cac59aa5f3
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 72f23a6a6f41e9abe288cc5ddd7d41b571b2a145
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

- [DONE][PRD-UI-ADMIN] T-261211113243ZAWH8H-admin-operations-01 운영 기록과 로그인·시스템 보존 주기
  - Date: 2026-12-14
  - Acceptance:
    - AC-5~8 운영 사건 수집과 30일 정리, 기존 달성 이력 보존, 관리자 데이터 스키마 준비
  - Checklist:
    - [x] 격리 DB 신규·업그레이드·실패 복구와 admin-events·admin-db 검사, PRD 범위 및 실행기 문서 동기화
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261211113243ZAWH8H-admin-operations-02 관리자 권한과 현황·포인트·로그 조회
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~8 관리자 재검증, 실시간 인원, KST 기간 합계 및 6분류 로그 페이지 조회
  - Checklist:
    - [x] admin-api·admin-db 권한 해제, 집계·페이지 경계·노출 필드와 접속 수 확인
  - Docs:
    - docs:prd/authentication-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261211113243ZAWH8H-admin-operations-03 회원별 수동 지급·차감과 불변 원장
  - Date: 2026-12-14
  - Acceptance:
    - AC-1·4·9 지급 예약액과 현재 잔액을 확인하고 수동 조정 및 감사 이력을 원자적으로 확정
  - Checklist:
    - [x] admin-api·admin-db에서 중복 요청, 권한 거부, 동시 차감과 응답 유실, 전체 롤백 검증
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261211113243ZAWH8H-admin-operations-04 회원별 업적 변경과 보상 유지 및 재달성
  - Date: 2026-12-14
  - Acceptance:
    - AC-1·10~12 회원별 전환, 최초 시점·보유와 착용 유지, 관련 활동 재달성과 중복 방지
  - Checklist:
    - [x] admin-api·admin-db 및 achievements-db·rankings-db에서 히든 외형과 기간별 집계 확인
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ADMIN] T-261211113243ZAWH8H-admin-operations-05 관리자 대시보드와 픽셀 달력·터미널 로그
  - Date: 2026-12-14
  - Acceptance:
    - AC-1~12 승인 시안 기반 조회·필터·회원별 변경과 오류 복구, 반응형 및 키보드 지원
  - Checklist:
    - [x] 디자인 지침과 픽셀 UI 동기화, 320·390·1440px 실제 앱과 DB 결과 대조 및 증거 보존
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-DATA-POINT-LEDGER] T-261211113243ZAWH8H-admin-operations-06 관리자 이력과 연결된 원장 불변성 회귀 검사
  - Date: 2026-12-14
  - Acceptance:
    - AC-9 기존 tests/wallet-db.test.ts에서 단일 원장 전체 삭제 거부(0A000)와 관련 테이블을 함께 지정한 경우의 원장 트리거 거부(55000)를 각각 검증한다. 제품 코드와 스키마는 그대로 유지한다.
  - Checklist:
    - [x] 기존 DB 통합 검사 UPDATE. 새 격리 wallet_test_<hex> DB에서 마이그레이션 후 pnpm test:wallet:db를 실행한다. 기존 트랜잭션·무조건 롤백과 SQL 원장 대조를 유지한다.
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
  - 2026-12-14 사용자 A로 관리자 대시보드 구현 승인. 테스트 계정으로 직접 확인할 화면을 제공했으며 로컬 검증 이후 main 스쿼시 병합은 별도 승인 대상으로 둔다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-14 | PASS  |
| `pnpm typecheck` | 2026-12-14 | PASS  |
| `pnpm build` | 2026-12-14 | PASS DB 없이 빌드 |
| `pnpm db:migrate` | 2026-12-14 | PASS 신규·업그레이드·재실행·실패 복구 |
| `Chrome /admin` | 2026-12-14 | PASS 320·390·1440px, 권한·SSE·필터·조정·응답 유실·재달성 |
| `pnpm test:auth` | 2026-12-14 | PASS 7 |
| `pnpm test:props` | 2026-12-14 | PASS 20 |
| `pnpm test:race` | 2026-12-14 | PASS 287 |
| `pnpm test:wallet` | 2026-12-14 | PASS 39 |
| `pnpm test:betting` | 2026-12-14 | PASS 3 |
| `pnpm test:wallet:db` | 2026-12-14 | PASS 12 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-events.test.ts` | 2026-12-14 | PASS 3 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-api.test.ts` | 2026-12-14 | PASS 7 |
| `pnpm exec tsx --conditions=react-server --test tests/admin-db.test.ts` | 2026-12-14 | PASS 13 |
| `pnpm exec tsx --conditions=react-server --test tests/achievements-db.test.ts` | 2026-12-14 | PASS 22 |
| `pnpm exec tsx --conditions=react-server --test tests/rankings-db.test.ts` | 2026-12-14 | PASS 5 |
| `pnpm exec tsx --conditions=react-server --test tests/profile-db.test.ts` | 2026-12-14 | PASS 6 |
| `pnpm exec tsx --conditions=react-server --test tests/collection-db.test.ts` | 2026-12-14 | PASS 8 |
| `pnpm exec tsx --conditions=react-server --test tests/betting-db.test.ts` | 2026-12-14 | PASS 24 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-db.test.ts` | 2026-12-14 | PASS 9 |
| `pnpm exec tsx --conditions=react-server --test tests/marquee-review-db.test.ts` | 2026-12-14 | PASS 12 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
<!-- lee-spec-kit:workflow-sync sha256:24fb087db1a9ab5d6aa65725d9b942c7b410258fa7c41f5be55be9e9d6c6dcc8 -->
