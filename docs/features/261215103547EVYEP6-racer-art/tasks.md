# Tasks: racer-art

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
- **브랜치**: `feat/261215103547EVYEP6-racer-art`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261215103547EVYEP6-racer-art/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 운영 검증의 신형 대응과 시안 표기
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 83a95e355139c1505bc90fbd5f3f7c2dc14ed279
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: e16d2a800932a864e69f23d968cf5a5f2ede292f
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

- [DONE][PRD-PROP-CATALOG] T-261215103547EVYEP6-racer-art-01 12종 로우폴리 모델과 투명 렌더 아이콘 및 충돌체 직접 제작
  - Date: 2026-12-15
  - Acceptance:
    - AC-1·3·5 시안별 형상·배색, 독립 치수, 투명 렌더, 용량과 삼각형 목표 충족
  - Checklist:
    - [x] 재생성 가능한 Blender 제작 코드와 새 버전 12쌍 및 hull 생성
    - [x] AABB 중심 축별 2mm와 대표 7자세 접지 오차 5mm 이내 확인
    - [x] 두 번 생성·외형 비교와 T01 정적·물리·lint·typecheck 검사
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-PROP-CATALOG] T-261215103547EVYEP6-racer-art-02 신규 에셋 편성 전환과 기존 경기 보존
  - Date: 2026-12-15
  - Acceptance:
    - AC-3·4 신규 DB와 기존 DB에서 동일 세대의 모델·이미지·충돌체 사용, 구 경기 보존
  - Checklist:
    - [x] 기본 명단과 시드·편성·구버전 재생 처리 및 운영 문서 갱신
    - [x] 신형 편성 후 호환 원복과 세 경기 자료 재생·보존 확인
    - [x] 격리 PostgreSQL과 T02 회귀 및 빌드·lint·typecheck 검사
  - Docs:
    - docs:prd/prop-catalog-overview.md
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/race-simulation-overview.md
    - docs:prd/runtime-deployment.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-PROP-CATALOG] T-261215103547EVYEP6-racer-art-03 경기장과 도감 표시 통합 및 5개 트랙 비교
  - Date: 2026-12-15
  - Acceptance:
    - AC-1~5 데스크톱·모바일, 실모델 12종 픽셀 출력 검수와 동일 시드 120경기 비교
  - Checklist:
    - [x] 신형 투명 아이콘과 기존 사진 표시 호환 및 PRD 갱신
    - [x] 브라우저 캡처·시뮬레이션 결과 및 최종 파일 실측 전달
    - [x] T03 테스트·빌드·lint·typecheck 검사
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-PROP-CATALOG] T-261215103547EVYEP6-racer-art-04 임의 회전 착지에서 충돌체 외곽 보정과 재검증
  - Date: 2026-12-15
  - Acceptance:
    - AC-3·4 신형 임의 자세 5mm 초과 원인 해소, 기존 경기 유지
  - Checklist:
    - [x] 표면을 지지하는 실제 메쉬 정점 보강, 모델·PNG·스탯 변경 없이 7자세 및 촘촘한 회전 검증
    - [x] 최종 120경기 같은 절차 재실행과 임의 착지 지지점 편차 5mm 이하 확인, 기존 전환·프리뷰·시드 회귀 및 시드 변경 시 문서 동기화
  - Docs:
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-TRACK-CONDITIONS] T-261215103547EVYEP6-racer-art-05 최종 신형 12종 대량 시뮬레이션과 트랙별 균형 분석
  - Date: 2026-12-15
  - Acceptance:
    - AC-4 확장 분석. 5개 트랙별 2400경기씩 총 12000경기, 레이서별 승률·트랙 편차와 물리·관전 시간 분석
  - Checklist:
    - [x] 실제 Rapier로 트랙별 200블록 × 12경기 균등 출전·위치 배정, 재현 가능한 입력과 원자료 검증
    - [x] 총합·트랙별 승률 및 기준 대비 편차, 시간 분위수·연장·종료 상한, 한계 및 이상치 기록. 게임 능력치와 동작 변경 없음
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-PROP-CATALOG] T-261215103547EVYEP6-racer-art-06 신형 레이서와 트랙 물리 밸런스 조정 및 재검증
  - Date: 2026-12-15
  - Acceptance:
    - 동일 12,000경기의 조정 전후 승률·순위별 평균 지급 배수·경기 시간 및 별도 시드 검증 결과를 비교하고 12종 각각 전체 승률 8~16%, 평균 지급액 7~11P/10P, 최소 한 트랙 균등 승률 이상 여부를 판정한다.
    - 기존 경기 스냅샷·전적과 고정 지급표를 유지하며 신규 편성의 실제 물리값과 표시 스탯을 일치시킨다.
  - Checklist:
    - [x] 레이서별 물리값과 트랙 5종의 설정 후보를 실험하고 트랙별 강점과 전체 편차를 비교한다.
    - [x] 기존 설정에서 편성된 경기의 계산·발행·재생을 확인하고 선정값을 신규 편성에 적용해 기존 경기 호환성, 정산, 경기 시간과 독립 시드 재검증 결과를 기록한다.
  - Docs:
    - docs:prd/prop-catalog-overview.md
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-simulation-overview.md
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/runtime-deployment.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261215103547EVYEP6-racer-art-07 연장 2배속과 벨트 가속·스프링 조정으로 자연 종료율 개선
  - Date: 2026-12-15
  - Acceptance:
    - 신규 편성의 60초 이후만 2배속으로 동기화하고 구 경기의 3배속 재생과 정산을 보존한다.
    - 복수 생존 1,191경기의 네 후보를 비교하고 전체 12,000경기에서 자연 종료율 99.9% 목표, 트랙별 상성, 지급액 및 처리 시간을 검증한다.
  - Checklist:
    - [x] 저장된 경기별 시간 규칙과 호환되는 연장 물리·리플레이·표시·이벤트를 구현한다.
    - [x] 서버 상한과 결과 판정, 준비 시간, 상한 관련 업적, 구버전 호환을 확인하고 조정 전후 비교 자료를 보존한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261215103547EVYEP6-racer-art-08 뉴턴도 놀랐다 획득 조건을 연장 관전 9초 이상 우승 적중으로 변경
  - Date: 2026-12-15
  - Acceptance:
    - 공식 타임라인 기준 9초 이상 연장 우승 적중만 인정하고 기존 보유자와 보상을 유지한다.
  - Checklist:
    - [x] 2배속과 3배속의 경계 직전·정각·직후, 무효와 패배 및 재처리를 검증한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-BETTING] T-261215103547EVYEP6-racer-art-09 전원 탈락 무효 판정과 베팅 전액 반환 및 전적 제외
  - Date: 2026-12-15
  - Acceptance:
    - 신규 전원 탈락은 우승자 없이 전액 반환하고 사용자·레이서 승패와 스트릭에 영향이 없다.
  - Checklist:
    - [x] 결과·정산·원장·예약 해제·통계·관전과 응원 활동의 트랜잭션 및 재시작 호환을 검증한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/race-simulation-overview.md
    - docs:prd/prop-catalog-overview.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261215103547EVYEP6-racer-art-10 ALL OUT 결과 화면과 동기화된 탈락 2종·반환 2종 TTS
  - Date: 2026-12-15
  - Acceptance:
    - 우승 연출 없이 전원 낙하와 경기 무효를 알리고 실제 반환이 확정된 당사자만 금액을 본다. 신규 TTS는 총 네 클립이다.
  - Checklist:
    - [x] 데스크톱·모바일·중간 입장·음소거·동작 줄이기·재접속에서 화면과 음성 동기화를 확인한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261215103547EVYEP6-racer-art-11 전원 탈락 히든 업적 3종과 전용 칭호 두 종·아바타 한 종
  - Date: 2026-12-15
  - Acceptance:
    - 관전·베팅 반환·ALL-IN 반환을 개별 판정하고 총 115개 중 히든 13개로 제공한다.
  - Checklist:
    - [x] 일반 취소 제외, 동시 달성, 보상 중복 방지, 미달성 조건 비공개와 기존 보관함 호환을 검증한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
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
| Blender 5.4.0 Alpha · scripts/prepare-arcade-racers.py | 2026-12-15 | 2회 생성 일치, [실측](decisions.md) |
| pnpm test:racers | 2026-12-15 | 33/33 (신규·기존) |
| pnpm lint | 2026-12-15 | 통과 |
| pnpm typecheck | 2026-12-15 | 통과 |
| pnpm build:init | 2026-12-15 | 통과 |
| pnpm test:race | 2026-12-15 | 346/346 |
| pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts | 2026-12-15 | 4/4 |
| PostgreSQL 17.12 격리 전환 | 2026-12-15 | [원복까지 통과](artifacts/postgres17.json) |
| pnpm build | 2026-12-15 | 통과, 기존 Edge 경고 7개 |
| Playwright 화면 검사 및 120경기 | 2026-12-15 | [화면 비교](artifacts/models.png) 통과, 추가 임의 회전 편차는 T04에서 보완 |
| 임의 방향 접지 및 보정 후 120경기 재검사 | 2026-12-15 | [통과](artifacts/physics/summary.json) |
| 12,000경기 · 25건 재실행 · 독립 CSV 검산 · 화면 1280/390 | 2026-12-15 | [분석 결과](artifacts/balance/index.html) 통과 |
| T06 · 12,000+3,000경기, UI 1280/390, 격리 PG, lint/typecheck/build/init, racers 33·race 349·betting 4·runtime-db 4 | 2026-12-15 | [통과](artifacts/balance-tuned/index.html) |
| T07 · 후보 4개, 15,000경기, UI 1280/390, 격리 DB, lint·typecheck·빌드 및 회귀 검사 | 2026-12-15 | [비교](artifacts/overtime/index.html) · [검증](artifacts/overtime/check.log) 통과 |
| T08~11 · 연장 9초, 전원 탈락 9건, 합산 반환, 음성 4개, 히든 3종 | 2026-12-16 | [재집계](artifacts/allout/records.csv) · [검증 근거](decisions.md) |
<!-- lee-spec-kit:workflow-sync sha256:aec89dd568dc6393d911ee37e68131351e3748b7de415f0a2074f20aaf7053b8 -->
