# Tasks: betting-settlement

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
- **브랜치**: `feat/261211113242ZU8WWJ-betting-settlement`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113242ZU8WWJ-betting-settlement/artifacts/review-profile.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 세션 교체 및 재동기화, 과거 페이지 정산, 접수 문서
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 69a16e889ebdd4e8e959e72dbdd19fae8641c384
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 0a42a122d106d763ac1dc8cb5696b6208a5ded0d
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

- [DONE][PRD-POINT-BETTING] T-261211113242ZU8WWJ-betting-settlement-01 베팅 저장 구조와 고정 지급 계산
  - Date: 2026-12-12
  - Acceptance:
    - AC-2·5의 고정 지급과 누적 전적을 검증하고 기존 계정·경기를 보존한다.
  - Checklist:
    - [x] 스키마·마이그레이션과 합산 계산, 예약 상한 및 검증 명령을 추가한다.
    - [x] 계획 1의 신규·이관·실패 복구 및 단위 검사를 실행하고 PRD 경제 규칙을 갱신한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-BETTING] T-261211113242ZU8WWJ-betting-settlement-02 원자적 접수와 본인 베팅 내역 API
  - Date: 2026-12-12
  - Acceptance:
    - AC-1·6의 한 대상 제약, 마감·중복·한도 보장과 비공개 내역을 제공한다.
  - Checklist:
    - [x] 지갑과 풀을 함께 갱신하고 개인 API와 참가자 집계를 구현한다.
    - [x] 계획 2의 PG 경합·실패 주입·HTTP 검사와 지갑 회귀를 실행하고 PRD에 API 계약을 기록한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-REWARDS] T-261211113242ZU8WWJ-betting-settlement-03 경기별 정산 복구와 관전자 구제
  - Date: 2026-12-12
  - Acceptance:
    - AC-3~5의 지급·환불·전적과 구제가 중복 없이 경기 순서대로 반영된다.
  - Checklist:
    - [x] 독립 실행기와 인증된 관전 연결의 생명주기를 연동하고 운영 문서를 갱신한다.
    - [x] 계획 3의 PG 장애·복구, 합산 정산·전적과 공개 경계, 경기 실행과 SSE 구제·격리를 검증한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-04 경기장 베팅과 개인 결과 화면
  - Date: 2026-12-12
  - Acceptance:
    - AC-1~7의 접수·구제·정산 내역을 양 화면에서 확인하며 관전을 유지한다.
  - Checklist:
    - [x] 스탯·고정 지급표와 확인, 내역·지갑 갱신 및 접근성 상태를 구현하고 디자인 문서와 PRD를 동기화한다.
    - [x] 계획 4의 양 화면 브라우저 시나리오와 전체 회귀를 확인한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-05 레이서 카드 포커스와 순위별 예상 지급액
  - Date: 2026-12-12
  - Acceptance:
    - AC-8~10에 따라 카드 선택으로 추적과 능력치·베팅 대상을 연결하고 합산 예상 지급액을 확정 전에 표시한다.
  - Checklist:
    - [x] 베팅용 드롭다운을 없애고 카드·추적 제어·확정 대상을 구분한다. 기존 픽셀 UI와 PRD·디자인 문서를 동기화한다.
    - [x] 양 화면에서 키보드·터치, 확정 전 무차감, 추가 금액과 ALL-IN 계산, 대상 잠금·마감·세션 전환 및 전체 회귀를 검증한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-06 이번 경기 총 베팅액과 레이서별 금액 분포 공개
  - Date: 2026-12-12
  - Acceptance:
    - AC-11~13의 실제 합계·점유율·최다 베팅 표시가 로그인 여부와 관계없이 같은 경기에서 동기화된다.
  - Checklist:
    - [x] 공개 조회와 기존 SSE에 집계만 연결하고 재접속·마감·취소·경기 교체를 검증한다.
    - [x] 카드 순서와 선택을 유지하고 빈 상태·공동 최다·고정 지급 불변을 확인한다. PRD·중계·디자인 문서를 갱신한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-07 베팅 테이블 제목과 연패 횟수 표기 정리
  - Date: 2026-12-13
  - Acceptance:
    - 선택 전 제목은 베팅 테이블이며 선택 후 합계와 순위별 예상 지급액을 유지한다.
    - 현재 연패는 음수 부호 없이 1연패·4연패 등으로 표시한다. 저장값과 연승 표시는 유지한다.
  - Checklist:
    - [x] 데스크톱·모바일에서 제목 및 예상 지급액, 음수·0·양수 전적과 기존 내역 동작을 확인한다.
    - [x] 설계 문서 표기 규칙을 맞추고 토큰·공통 UI·워크벤치 영향 여부를 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-08 베팅·포인트 내역을 10건씩 페이지로 전환
  - Date: 2026-12-13
  - Acceptance:
    - AC-14~15. 두 내역 모두 최신순 최대 10건, 이전·현재 페이지·다음 표시, 이전 내역으로 이동해도 현재 접수와 잔액을 유지한다.
  - Checklist:
    - [x] 빈 목록과 10·11·21건, 양 끝, 이동 실패 재시도, 과거 페이지에서 주기 조회·추가 접수·정산, 계정 교체와 지갑 재진입을 확인한다.
    - [x] 데스크톱·모바일 키보드 및 터치 검증, PRD와 디자인 문서 동기화, 공용 UI·토큰·워크벤치 영향 확인
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113242ZU8WWJ-betting-settlement-09 설정 오른쪽에 계정 아이콘과 프로필 메뉴 제공
  - Date: 2026-12-13
  - Acceptance:
    - AC-16~17. 비로그인 시 로그인 모달, 로그인 시 계정명·잔액·로그아웃만 제공한다.
  - Checklist:
    - [x] 계정명·잔액·로그아웃 외 항목 부재, 사진 실패 대체, 키보드와 바깥 클릭 닫기, 잔액 갱신 및 로그아웃 시 개인 정보 제거와 관전 유지를 검증한다.
    - [x] 데스크톱·모바일 키보드 및 터치 검증, PRD와 디자인 문서 동기화, 공용 UI·토큰·워크벤치 영향 확인
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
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
  - 2026-12-13 사용자가 구현 결과(51fd51a)와 검증 내역을 확인한 뒤 A로 구현을 승인했다. 로컬 검증을 진행하며 main 병합은 별도 승인 대상이다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `Chrome 표기·내역·프로필` | 2026-12-13 | PASS 1440×900 및 390×844, 격리 PG17·세션, 사진 및 503 모의 |
| `Chrome 실시간 집계` | 2026-12-13 | PASS 두 세션과 관전자, 104·107라운드 SQL·SSE·HTTP, 110라운드 동일 계정 별도 접수, 모의 취소와 최대 금액 |
| `Chrome 카드 선택·합산` | 2026-12-12 | PASS 두 화면, 99라운드 및 모의 실패 |
| `Chrome 경기장` | 2026-12-12 | PASS 실제 8회차, 키보드·터치 에뮬레이션, 모의 오류·취소 및 세션 교체 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-13 | PASS 위반 없음 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts` | 2026-12-13 | PASS 9건 |
| `pnpm test:props` | 2026-12-13 | PASS 17건 |
| `pnpm test:auth` | 2026-12-13 | PASS 2건 |
| `실행기 재시작 및 Chrome SSE` | 2026-12-12 | PASS 4건 단일 복구, 재접속 구제 1건 |
| `로컬 HTTP·SSE` | 2026-12-12 | PASS 두 세션, 200·400·401·403·409, 8·10인 공개 경계 |
| `pnpm build` | 2026-12-13 | PASS Next 및 실행기 |
| `pnpm test:race` | 2026-12-13 | PASS 106건 |
| `pnpm test:betting:db` | 2026-12-13 | PASS 22건 |
| `pnpm db:generate / pnpm db:migrate` | 2026-12-12 | PASS PG17.12 신규·이관·충돌 복구 및 재적용 |
| `pnpm test:wallet:db` | 2026-12-13 | PASS 12건 |
| `pnpm test:wallet` | 2026-12-13 | PASS 4건 |
| `pnpm test:betting` | 2026-12-13 | PASS 3건 |
| `pnpm typecheck` | 2026-12-13 | PASS 통과 |
| `pnpm lint` | 2026-12-13 | PASS 통과 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:af33b321bbcdd4f6a3e7ee87f1b0d5e77a9067fa1a20edfb8ee73f9e1e71e2e5 -->
