# Tasks: app-foundation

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
- **브랜치**: `feat/261211113215MCB8XU-app-foundation`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113215MCB8XU-app-foundation/artifacts/review-trace.json
- **Feature 리뷰 Decision**: 결정: changes_requested — lint 범위, Node.js 최소 버전, PostgreSQL 유휴 연결 처리
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 34bd818d94571671e50323e55e9e735c6840c12e
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: b7b176c2858fd7d4f83775f95a28120ab680e878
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

- [DONE][PRD-ARCH-STACK] T-261211113215MCB8XU-app-foundation-01 Next.js 앱과 FSD 공용 UI 초기화
  - Date: 2026-12-11
  - Acceptance:
    - AC-1 · PostgreSQL 없이 개발 서버의 /가 HTTP 200으로 Treadmill Arena 제목과 이름이 개발 환경인 공용 Badge를 렌더링한다. Badge의 계산된 display는 inline-flex다.
    - AC-4 기반 · 새 설치에서 pnpm lint, pnpm typecheck, pnpm build가 DB 접속이나 개발 서버에 의존하지 않는다.
    - 확인 결과 · Orca 접근성 스냅샷에서 제목과 상태 이름을 확인했다. 같은 요소에 data-slot=badge 및 계산 스타일 display=inline-flex가 적용되었고 GET /는 HTTP 200이었다.
    - 확인 결과 · Node.js 22.23.2와 pnpm 10.34.5에서 frozen lockfile 설치 후 DB와 개발 서버 없이 lint·typecheck·build가 모두 통과했다.
  - Checklist:
    - [x] Node.js 22와 pnpm 10 설정, 패키지 매니저 고정 및 lockfile을 추가한다.
    - [x] App Router·TypeScript strict·Tailwind·shadcn/ui 구성과 src/app, src/shared/ui, src/shared/lib 경계를 만든다.
    - [x] HTTP·브라우저 관찰과 lint·typecheck·build를 확인한다. 루트 README는 온보딩 태스크에서 추가한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-DATA-SCHEMA] T-261211113215MCB8XU-app-foundation-02 로컬 PostgreSQL과 Drizzle 마이그레이션 연결
  - Date: 2026-12-11
  - Acceptance:
    - AC-2 · Compose DB와 db:check가 동작한다. 기준 migration 위에 임시 fixture를 적용·재실행하면 두 번 모두 종료 코드 0이며 샘플 행과 migration 이력이 두 번째 적용 후에도 동일하다.
    - AC-3 · 환경 누락과 닫힌 포트에서 실패하고 합성 URL·비밀번호를 출력하지 않는다. 정상 URL 복구 후 연결을 확인한다. 실제 .env 파일은 Git에서 제외한다.
    - 확인 결과 · 격리 Compose의 PostgreSQL 17이 준비 상태에 도달했다. baseline 적용 후 psql에서 이력 1건을 확인했다. 중복 실행이 실패하도록 작성한 임시 fixture는 두 번의 migrate가 모두 성공했고, 두 실행 후 샘플 행과 마이그레이션 이력 2건이 같았다.
    - 확인 결과 · 환경 파일이 없거나 닫힌 포트로 지정했을 때 종료 코드 1이었고 stdout·stderr에 테스트 URL과 비밀번호가 없었다. 올바른 환경을 복원하니 종료 코드 0이었다. Git은 .env와 .env.local을 무시하고 .env.example은 추적할 수 있다.
  - Checklist:
    - [x] 루프백 Compose db와 health check, 볼륨, 포트 재설정, .env.example을 추가한다.
    - [x] 서버 DB 연결, Drizzle config·스키마, db:check·db:generate·db:migrate와 추적할 기준 migration을 마련한다.
    - [x] 이 작업의 분리된 Compose 프로젝트·빈 DB에서 정상·실패·복구·재실행을 확인하고 임시 fixture와 생성한 실행 자원만 정리한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-OPS-RUNTIME] T-261211113215MCB8XU-app-foundation-03 개발 온보딩 문서와 lee-spec-kit 완료 검사 등록
  - Date: 2026-12-11
  - Acceptance:
    - AC-1~AC-4 · 설치, DB 구동과 확인, 앱 실행, 검사 절차를 README에서 찾을 수 있다.
    - AC-4 · pnpm lint, pnpm typecheck, pnpm build가 workflow.featureChecks에 등록돼 있고 앱·DB 없이 통과한다.
    - 확인 결과 · README의 설치·환경변수·Compose·Drizzle·실행 순서를 독립 체크아웃에서 재현했다. 루트 README와 constitution의 경로·명령이 구현 및 환경 예시와 일치한다.
    - 확인 결과 · CLI를 통해 workflow.featureChecks에 pnpm lint, pnpm typecheck, pnpm build를 등록했다. 세 명령은 테스트용 DB와 개발 서버를 종료한 상태에서 새 체크아웃에 대해 모두 성공했다.
  - Checklist:
    - [x] 루트 README와 constitution에 실제 실행 명령, 앱·DB 파일 경계, 로컬 설정 방식을 적는다.
    - [x] lee-spec-kit config --checks-file로 lint·typecheck·build를 등록한다.
    - [x] 정해진 세 명령과 온보딩 절차를 확인한다.
  - Docs:
    - project:README.md
    - docs:agents/constitution.md
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/README.md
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
  - 2026-12-11 사용자 응답 `A`로 구현을 승인하고 로컬 검증 진행을 요청함.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 2026-12-11 | PASS · Node.js 22.23.2, pnpm 10.34.5 |
| `pnpm lint` | 2026-12-11 | PASS · 새 체크아웃에서 앱·DB 종료 후 |
| `pnpm typecheck` | 2026-12-11 | PASS · 새 체크아웃에서 앱·DB 종료 후 |
| `pnpm build` | 2026-12-11 | PASS · 새 체크아웃에서 앱·DB 종료 후 / 정적 렌더링 |
| `pnpm dev + curl + Orca browser` | 2026-12-11 | PASS · HTTP 200, 제목과 status 이름, display inline-flex |
| `docker compose config --quiet + docker compose up --wait db` | 2026-12-11 | PASS · 테스트 프로젝트에서 PostgreSQL 17 준비·루프백 포트 확인 |
| `pnpm db:check` | 2026-12-11 | PASS · 정상 0, 누락 및 연결 불가 1, 자격증명 미출력, 복구 후 0 |
| `pnpm db:generate + pnpm db:migrate` | 2026-12-11 | PASS · 기준 SQL 기록 확인, 동일 fixture 두 번 적용 후 psql 샘플 행·적용 이력 동일 |
| `git check-ignore + git ls-files` | 2026-12-11 | PASS · 로컬 환경 파일 제외 및 예시 추적 가능 |
| `새 체크아웃 온보딩 smoke` | 2026-12-11 | PASS · frozen 설치, Compose 준비·연결, migrate 2회 후 이력 1건, GET / 200 |
| `lee-spec-kit config --checks-file` | 2026-12-11 | PASS · featureChecks에 pnpm lint·typecheck·build 등록 확인 |
| 중첩 worktree fixture의 `pnpm lint` | 2026-12-11 | PASS · 수정 전 동일 fixture에서 실패를 재현했고, 수정 후 lint 통과 |
| Node.js 22.13.0의 frozen 설치·lint·typecheck·build | 2026-12-11 | PASS · 선언한 최소 Node.js 런타임에서 검증 |
| 격리 PostgreSQL 재시작과 공유 풀 재사용 | 2026-12-11 | PASS · 유휴 오류 처리, 자격증명 미출력, 재시작 후 같은 풀에서 쿼리 성공 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:6f507c7c2d226a8eec0d0bb157934f952de2e8a7c537304def238b5c303fe18a -->
