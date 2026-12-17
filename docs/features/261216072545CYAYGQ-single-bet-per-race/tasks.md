# Tasks: single-bet-per-race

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
- **브랜치**: `feat/261216072545CYAYGQ-single-bet-per-race`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261216072545CYAYGQ-single-bet-per-race/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 장기 영수증 장애와 확정 거절 복구
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 1e93507ea060bae3f2a2557aaf796a152b207716
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: f40317377cd423cff798e985fe957b2b3b8ec503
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

- [DONE][PRD-POINT-BETTING] T-261216072545CYAYGQ-single-bet-per-race-01 계정별 경기 첫 접수 고정과 기존 정산 호환
  - Date: 2026-12-16
  - Acceptance:
    - 동시·직접·구버전 요청에서도 한 번만 차감하고 기존 영수증과 누적 내역은 보존한다.
  - Checklist:
    - [x] 지갑·경기 잠금과 기존 영수증 재사용을 유지하며 추가 갱신 제거, 유효한 새 요청은 기확정 시 409 거절
    - [x] 영수증 미발견 시 현재 경기의 본인 베팅 유무를 구분하고 복구 응답을 검증
    - [x] 격리 PostgreSQL에서 베팅·업적 전체 DB 테스트와 과거 복수 영수증 지급·반환 및 실패 롤백 검증
    - [x] 상품 규칙·API·경기 참여 지표와 업적 문서 동기화
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
  - Verification: 격리 PostgreSQL 17 베팅 29/29, 업적 27/27. 20P 중 5P 접수 후 잔액·예약 15P, 차감·참여 각 1건. 과거 1+1P의 3위 3P, 취소 15P 환불 1건, 6승 4패 60% 순위 확인. lint·typecheck(환경파일 제외 복사본)·diff·문서 감사 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216072545CYAYGQ-single-bet-per-race-02 다중 탭과 응답 유실 시 확정 상태 복구
  - Date: 2026-12-16
  - Acceptance:
    - 미확인 요청은 잠그고 동일 요청만 복구하며 다른 창의 기확정은 실제 베팅 정보로 갱신한다.
  - Checklist:
    - [x] 직접 요청·재전송 경로 공통 차단과 스코프·경기별 상태 동기화, 기존 충돌 코드 안내 수정
    - [x] 영수증 미발견·조회 실패·지연 성공·탭 선점·다음 경기·계정 교체를 분리하고 원 요청의 수동 재시도 조건 검증
    - [x] 격리 계정과 모의 네트워크로 복구·재시도·중복 차단을 확인하고 티켓 관련 테스트 실행
  - Verification: Chrome 복구 12건, 200·409 직후 각 GET 503 두 차례에도 추가 POST 0건. 복원 후 러버덕 5P·잔액 13,736P, 달걀 10P·잔액 13,731P 확인. 계정별 차감·영수증·베팅 각 1건, 공개 풀과 DB 55P 일치. 경기 전환은 SSE·조회 모의. test:betting 6개와 lint·typecheck·diff 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216072545CYAYGQ-single-bet-per-race-03 경기당 1회 안내와 베팅 완료 패널
  - Date: 2026-12-16
  - Acceptance:
    - 확정 후 금액과 확정 조작은 사라지고 기존 확정액과 예상 지급표는 다른 레이서를 관찰해도 유지된다.
  - Checklist:
    - [x] 확정 전 변경 불가 안내, 확정 후 대상·금액·잔액과 지급표 고정, 마감·결과·비로그인 표시 유지
    - [x] 카드 선택과 관찰·추적을 구분하고 불필요한 자동 스크롤 차단, 응원 기본 대상과 내역 확인
    - [x] 데스크톱·모바일·키보드·재접속 검증, PRD와 디자인 규칙 및 공통 토큰·디자인 예시 영향 확인
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: 1440·390·320px에서 수박 5P 확정 후 러버덕 관찰 시 잔액 15P 및 15/10/7/5/0P 유지, 입력과 자동 이동 없음. GET 장애, 전액 잔액 변경, 키보드, 네트워크 복귀, 계정 교체, 마감·정산·다음 경기 확인. 기존 능력치·배수·소수점 안내 유지. 공통 토큰·디자인 예시 영향 없음. 응원 테스트 31건, 전체 자동 검사와 별도 DB 검사, 문서 감사·diff 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216072545CYAYGQ-single-bet-per-race-04 예상 지급 제목과 경기당 베팅 횟수 안내 문구 수정
  - Date: 2026-12-17
  - Acceptance:
    - 선택·확정 후 제목은 금액과 예상 지급만 표시하고 확정 전에는 경기당 1회 베팅 가능 (변경 불가)로 안내한다.
  - Checklist:
    - [x] 금액 미선택 시 베팅 테이블 유지, 5P 선택 및 완료 시 5P 예상 지급, 나머지 금액도 동적 표시
    - [x] 확정 전 안내와 디자인 문서 문구 동기화, 지급 계산은 그대로 유지
    - [x] 로컬 Chrome 데스크톱 및 320px에서 잘림과 완료 전후 텍스트 확인, lint·typecheck·test:betting·diff·문서 감사
  - Docs:
    - docs:designs/design-system.md
  - Verification: Chrome 1440·320px에서 선택 전 베팅 테이블, 금액별 제목과 확정 후 5P 예상 지급, 1회 안내 및 가로 넘침 0px 확인. 320px 확정 전 캡처만 고정 경기 사용. lint·typecheck·베팅 6건·문서 감사·diff 통과. 계산 변경 없음.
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
| `pnpm build` | 2026-12-16 | PASS  |
| `pnpm test:auth` | 2026-12-16 | PASS 7 |
| `pnpm test:props` | 2026-12-16 | PASS 33 |
| `pnpm test:race` | 2026-12-16 | PASS 370 + 9 |
| `pnpm test:wallet` | 2026-12-16 | PASS 41 |
| `pnpm test:betting` | 2026-12-17 | PASS 6 |
| `pnpm test:betting:db` | 2026-12-16 | PASS 29 |
| `pnpm test:achievements:db` | 2026-12-16 | PASS 27 |
| `pnpm exec tsx --test tests/race-cheer-display.test.ts` | 2026-12-16 | PASS 31 (부분 재검사) |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

[실제 패널과 변경 전후 비교](artifacts/change-report.html#verified) · 로컬 격리 계정과 PostgreSQL 17. 실제 Google 인증과 운영 거래는 제외했다.

2026-12-17 사용자가 A로 e19d543까지의 경기당 베팅 1회 제한과 안내 문구 수정 결과를 승인했다. main 스쿼시 병합은 별도 승인 대상이다.
