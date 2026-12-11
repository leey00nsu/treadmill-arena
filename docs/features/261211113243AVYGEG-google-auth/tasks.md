# Tasks: google-auth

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
- **브랜치**: `feat/261211113243AVYGEG-google-auth`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113243AVYGEG-google-auth/artifacts/review-trace.json
- **Feature 리뷰 Decision**: 결정: changes_requested — DB 세션 폐기, 직접 ID 토큰 경로, 검증·문서 근거
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 90f5d191c0c10261327c46ef7aaa114269d2cec8
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 6428f1dae9ea854bfca918d2f5c5a5e9db2f5720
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

- [DONE][PRD-DATA-SCHEMA] T-261211113243AVYGEG-google-auth-01 Google 인증 서버와 PostgreSQL 스키마 연결
  - Date: 2026-12-11
  - Acceptance:
    - 빈 PostgreSQL에서 기존 기준 SQL과 인증 마이그레이션을 적용하고 재실행할 수 있으며 직접 조회한 인증 테이블과 마이그레이션 이력이 일치한다. 실패한 임시 SQL의 부분 적용과 이력 잔류가 없고 정상 SQL로 복구할 수 있다.
    - OAuth 설정이 없을 때 공개 /는 200이고 인증 요청에는 고정 오류가 반환된다. 설정을 채운 로컬 테스트 환경에서 Google 승인 시작 경로와 콜백을 확인하고 알려진 테스트 계정의 이메일·비밀번호 요청은 성공하거나 세션을 발급하지 않는다.
    - 확인 결과 · 격리 PostgreSQL에서 정상 설치·재실행, 실패 주입 시 인증 스키마와 이력 전체 롤백, 정상 SQL 재적용을 확인했다.
    - 확인 결과 · 설정 없이 공개 /는 200, 인증 GET·POST는 고정 503이었다. 합성 설정으로 Google 승인 URL·콜백·state·PKCE를 확인했다. 이메일·비밀번호 로그인과 가입은 비활성 400을 반환하고 세션을 발급하지 않았다.
  - Checklist:
    - [x] Better Auth 1.7.30과 Drizzle Adapter를 고정하고 공식 auth CLI의 PostgreSQL Drizzle 스키마를 기존 schema와 마이그레이션 흐름에 연결한다.
    - [x] Google만 제공하는 lazy 서버 인증 설정과 /api/auth/[...all] 경로, 주석이 있는 환경 변수 예시를 추가한다. Google 계정은 sub로 연결하며 role은 서버가 관리한다.
    - [x] 격리 DB에서 실패·복구·마이그레이션 재실행, 환경 누락·Google 시작·비밀번호 비활성 경로를 확인한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-AUTH-ACCESS] T-261211113243AVYGEG-google-auth-02 세션 권한 검사와 관리자 회수 정책 구현
  - Date: 2026-12-11
  - Acceptance:
    - 검증된 Google 허용 이메일만 가입·재로그인에서 admin 역할을 얻는다. 게스트와 일반 유저의 /admin 요청은 404이고 위조한 역할 입력은 관리자 접근으로 이어지지 않는다.
    - 같은 서명 설정·세션·쿠키·저장 admin 역할을 유지한 채 목록만 변경한 뒤 첫 /admin 요청이 404다. 공용 관리자 검사 뒤의 쓰기는 실행되지 않으며 유효한 기존 세션은 일반 보호 동작에 계속 쓸 수 있다.
    - 확인 결과 · 격리 Google 응답을 사용해 실제 콜백·state·PKCE와 PostgreSQL 어댑터 트랜잭션을 거쳤다. 같은 sub로 재로그인했을 때 이메일·검증 상태에 따라 역할이 동기화되었고 역할 위조는 400이었다.
    - 확인 결과 · 공개 / 200, 일반·게스트 /admin 404, 허용 관리자 /admin 200이었다. DB·서명 설정·admin 역할과 쿠키를 유지하고 ADMIN_EMAILS만 바꾼 뒤 첫 /admin은 404, 보호 관리자 쓰기는 부작용 없이 거부됐으며 일반 세션은 계속 동작했다.
  - Checklist:
    - [x] 검증된 Google 이메일만 쓰는 서버 역할 동기화와 현재 세션·목록을 검사하는 공용 권한 검사, /admin 진입점을 연결한다.
    - [x] Node.js 테스트와 tsx를 사용해 외부 OAuth·DB가 필요 없는 pnpm test:auth 정책 회귀 검사와 역할 위조 사례를 추가한다.
    - [x] 격리된 DB에서 발급한 동일 테스트 세션으로 실제 /admin HTTP 응답과 일반 세션 경계를 확인한다. 테스트 헬퍼는 로컬 시험 범위에서만 사용한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-AUTH-ACCESS] T-261211113243AVYGEG-google-auth-03 공용 로그인 모달과 OAuth 설정 안내
  - Date: 2026-12-11
  - Acceptance:
    - /에서 Google 로그인 모달을 열고 닫을 수 있고 취소·실패 뒤에 비밀 노출이나 보호 동작 실행 없이 다시 시도한다. 세션으로 로그인 상태가 표시되고 로그아웃 후 종전 쿠키로 보호 요청을 재호출하면 거부된다.
    - 인증 설정 안내에서 Google 콜백·개발 환경변수·마이그레이션·관리자 목록 동작을 확인할 수 있다. 실계정 Google 완료와 로컬 테스트 세션 결과를 구분해 기록한다.
    - 확인 결과 · 390px 브라우저에서 Enter로 모달을 열고 설정 누락 503의 안내를 확인했다. Escape로 닫았을 때 로그인 버튼으로 포커스가 돌아왔다. 동의 취소와 state 누락은 고정 안내를 표시했고, 세션을 발급하지 않았다. 재시도는 새로운 state를 사용했으며 보호 요청은 실행되지 않았다.
    - 확인 결과 · 격리 PostgreSQL의 일반·관리자 세션으로 로그인 표시와 로그아웃을 확인했다. 브라우저 로그아웃에 사용한 쿠키를 다시 전송하자 /api/auth/get-session은 200과 null, /admin은 404를 반환했다.
    - 확인 결과 · 인증 개요에 Google 승인 콜백, 환경변수, 마이그레이션, 허용 목록 판정과 검증 절차를 기록했다. 실제 Google 계정 가입·재로그인과 운영 OAuth 토큰 교환은 실계정 자격증명이 없어 미검증이다.
    - 리뷰 반영 결과 · Desktop 1280px에서 Enter·Escape, 실패 안내와 포커스 복귀를 확인했다. DB 삭제 실패 시 503으로 쿠키를 유지했고, 재시도에 성공하면 DB 세션을 삭제한 뒤 쿠키를 만료시켰다. 직접 ID 토큰 로그인은 거부됐다.
  - Checklist:
    - [x] 공용 모달·Google 시작·로그인/로그아웃 UI를 /에 연결하고 접근성·모바일 및 오류 흐름을 검증한다.
    - [x] 격리 테스트 세션으로 로그인 상태와 로그아웃 전후를 확인한다. 실제 Google 자격증명 환경에서 가입·재로그인과 sub/역할을 검증하거나 미검증 항목을 명확히 기록한다.
    - [x] 인증 개요를 작성하고 최종 검사와 결과를 기록한다.
  - Docs:
    - docs:prd/authentication-overview.md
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

- 2026-12-11 · 사용자가 구현 승인 단계에서 `A`로 응답했다. 승인 범위는 Google 인증 구현과 공유된 로컬 검증 결과다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-11 | PASS · 로그인 모달과 OAuth 복귀 경로 포함 |
| `pnpm typecheck` | 2026-12-11 | PASS · 로그인 모달과 OAuth 복귀 경로 포함 |
| `pnpm build` | 2026-12-11 | PASS · Google OAuth 설정 없이 빌드 |
| `pnpm db:generate + pnpm db:migrate` | 2026-12-11 | PASS · PostgreSQL 17 격리 DB, 테이블 4개·이력 2개, 실패 롤백·재시도·재실행 |
| `인증 HTTP 스모크` | 2026-12-11 | PASS · 공개 200, 인증 설정 누락 503, Google 시작 URL·state·PKCE, 비밀번호 비활성 및 세션 미발급 |
| `pnpm test:auth` | 2026-12-11 | PASS · 2개. 현재 허용 목록, Google 콜백 역할과 계정 식별, 역할 입력 거부 |
| `격리 PostgreSQL 권한 HTTP 스모크` | 2026-12-11 | PASS · 게스트/일반/위조 요청 404, 관리자 200, 동일 세션 첫 요청 404와 일반 접근 유지 |
| `로그인 모달 브라우저·HTTP 스모크` | 2026-12-11 | PASS · 390px·1280px, Enter/Escape와 포커스 복귀, 설정 누락 503, 동의 취소·state 누락과 재시도, 외부 복귀 거부 403 |
| `격리 PostgreSQL 로그아웃 스모크` | 2026-12-11 | PASS · 브라우저 로그아웃 후 같은 쿠키의 세션 조회 200/null·관리자 404, DB 마이그레이션 2회 |
| `격리 PostgreSQL 리뷰 반영 HTTP 스모크` | 2026-12-11 | PASS · DB 삭제 실패 503·쿠키 유지, 성공 재시도는 쿠키 만료·세션 삭제, 이전 쿠키의 관리자 404·세션 null, 빈 세션 재로그아웃 200, 외부 origin 403, 직접 ID 토큰 404·세션 미발급, Google 승인 시작 200 |
| `Google 실계정 가입·재로그인` | 2026-12-11 | 미검증 · 등록된 Google OAuth 자격증명 필요 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:bb06eef85efaacacd2a45bbf13558e0027d3faebbc6c92c668873ad50bc8115c -->
