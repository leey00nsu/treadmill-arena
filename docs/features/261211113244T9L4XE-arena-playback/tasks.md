# Tasks: arena-playback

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
- **브랜치**: `feat/261211113244T9L4XE-arena-playback`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113244T9L4XE-arena-playback/artifacts/extension-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 모바일 좌우 낙하 가시성 보완과 실물 청취 한계 기록
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: ef96d51281d9e34a6e58a0d95759cbc308272160
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 998f835f16105c0f67b0bb3e50b0b314f96a8607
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

- [DONE][PRD-RACE-CYCLE] T-261211113244T9L4XE-arena-playback-01 공개 경기장 입장과 SSE 시계 동기화
  - Date: 2026-12-12
  - Acceptance:
    - AC-1·2 비로그인 입장, 두 시계, 단절·복귀, 역순·중복과 취소를 검증한다.
    - 동기화 7건·typecheck·변경 파일 ESLint 통과. 모의 GET과 SSE로 Chrome 두 컨텍스트의 ±5분 시계에서 60·65초 표시 일치, 공개 200, 역순·취소·복귀, 연결 최대 한 개와 이탈 후 0개를 확인했다.
  - Checklist:
    - [x] 공개 /arena와 텍스트 상태, 중계 구독·재시도·해제, 보정 시계 및 순서 검사를 구현한다.
    - [x] 격리된 브라우저 두 개와 race-arena-sync 단위 검사로 상태와 재연결을 대조한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113244T9L4XE-arena-playback-02 공개 리플레이 검증과 보간 및 착지 재생
  - Date: 2026-12-12
  - Acceptance:
    - AC-1~3 현재 시각 기준 틱·포즈·탈락과 종료 후 착지를 검증하고 이전 자료와 손상을 차단한다.
    - 재생 검사 6건과 전체 경주 74건, typecheck·변경 범위 ESLint 통과. Chrome에서 고정 4자료, 파일 손상 후 복구·취소·연결 재사용과 /dev/race의 탐색·재계산을 확인했다.
  - Checklist:
    - [x] 중계 파일 수신과 취소, 디코딩·검증, 공용 보간과 상대 낙하 시계를 연결한다.
    - [x] race-arena-playback 검사와 프리뷰 회귀로 연장·짧은 마지막 표본·손상·복구를 확인한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-03 픽셀 3D 러닝머신과 레이서 모델 및 세 카메라
  - Date: 2026-12-12
  - Acceptance:
    - AC-2~5 레이서와 무대의 픽셀 윤곽, 정면·탑뷰·추적 전환, 착지 후 복귀 및 그래픽 대체 경로를 확인한다.
    - 카메라 5건과 전체 경주 79건, typecheck·변경 범위 ESLint 통과. 8·10종 Chrome 화면과 회전·전후좌우 낙하·착지·WebGL/GLB 복구·이탈 정리를 확인했다. D001에 틱 대조와 복귀 순서를 기록했다.
  - Checklist:
    - [x] 공개 화면에 실제 GLB, 벨트·조명·배경, RenderPixelatedPass와 시점 선택을 연결한다.
    - [x] 카메라 검사와 실제 화면에서 픽셀 강도 비교, 8~10종·양쪽 폭·착지, 오류 재시도와 자원 해제를 확인한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-04 반응형 관전 HUD와 중계 효과 및 결과 전환
  - Date: 2026-12-12
  - Acceptance:
    - AC-1~5 화면별 실제 중계, 입장·복귀, 탈락과 확정 우승, 접근성, 두 경기 연속 재생을 검증한다. 42라운드 고정 시각의 실제 렌더 틱과 착지 전 RESULT 처리 순서를 대조한다.
    - 이벤트 검사 4건, 전체 자동 검사 108건·배포 빌드 통과. Chrome 360·1280·1440px, 실중계 두 경기와 다음 편성, 시각·착지·우승 순서 확인. [캡처](./artifacts/change-report.html#verified)와 [측정](./decisions.md#performance-evidence)을 보존했다.
  - Checklist:
    - [x] 공용 픽셀 UI와 효과를 연결하고 카메라·소리·동작·탭 조작, 모바일 고정 구성을 완성한다.
    - [x] 이벤트 검사, 브라우저 실중계 및 화면·성능 검증 후 PRD와 디자인 가이드를 동기화한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-05 픽셀 대상 선택과 스크롤바 및 후방 착지 이름표
  - Date: 2026-12-12
  - Acceptance:
    - 네이티브 선택 목록을 키보드·터치 지원 픽셀 목록으로 바꾸고 명단·피드·선택 영역의 스크롤바와 후방 착지 이름표를 검증한다.
    - AC-6 · Chrome 360·1280px/DPR 1·2 및 800×360 회전, 터치 모사·키보드·소진·교체 통과. [목록](./artifacts/screens/picker-360.png)과 [후방](./artifacts/screens/rear-label.png) 최대 오차 0.062 CSS px. 카메라 7건, 경기 78+8건, lint·typecheck 통과.
  - Checklist:
    - [x] 픽셀 목록·스크롤 요소를 공용화하고 비활성·포커스·추적 상태 및 좁은 화면을 확인한다.
    - [x] 후방으로 떨어지는 대상의 이름을 보조 화면에 맞춰 표시하고 착지 후 정리한다.
    - [x] AC-6 · 360·1280px와 DPR 1·2에서 초점·선택 경합, 터치, 후방 좌표를 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113244T9L4XE-arena-playback-06 서버 충돌 기록 및 리플레이 배포
  - Date: 2026-12-12
  - Acceptance:
    - 서버가 레이서·레일·범퍼 충격의 틱, 대상, 지점, 강도를 기록하고 기존 경기와 같은 결과를 유지한다.
    - AC-8 · 시드 42 다섯 트랙의 물리·리플레이 동일, 충돌 928건 재현, 92라운드 실제 게시·관전 확인. typecheck·lint 및 경기 89+8건 통과. [근거](./decisions.md#서버-충격-확인)
  - Checklist:
    - [x] 벨트·미세 접촉·지속 접촉을 걸러내고 동일 입력에서 기록과 기존 물리 결과를 대조한다.
    - [x] 게시부터 디코딩까지 확인하고 이전 파일과 비정상 충돌 데이터에서도 정상 경기를 보존한다.
    - [x] AC-8 · 5트랙 기준 출력과 비교하고 512KiB 초과 시 별도 파일 전체 왕복, 누락·오류 격리와 세계 좌표를 검증한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-07 ElevenLabs 아케이드 음원과 경기 효과 및 볼륨 제어
  - Date: 2026-12-12
  - Acceptance:
    - 비공개 생성 음원을 로컬에서 재생하고 사용자 입력과 경기 단계에 동기화하며 기본 무음·볼륨·복귀 정리를 검증한다.
    - AC-7 · [음원 제작과 검증](./decisions.md#음원-제작과-검증). 12종 Chrome 재생, pixel-effects 9건·경기 97건·lint·typecheck 통과.
  - Checklist:
    - [x] 충돌 강도별 4종을 포함한 효과음 12종과 생성 근거를 관리하고 음량·음소거 및 오류 대체를 연결한다.
    - [x] 출발, 벨트, 충돌, 탈락, 우승, UI 조작을 확인하고 응원은 공용 예시에만 연동한다.
    - [x] AC-7 · 비공개 생성 한도와 로컬 음원 12개의 디코딩·모터 이음새, 탭 복귀와 로드 실패를 확인한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/treadmill-arena-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-08 충돌 강도별 픽셀 효과와 동기 재생
  - Date: 2026-12-12
  - Acceptance:
    - 서버 틱을 기준으로 강도별 소리와 충돌 지점의 픽셀 효과를 동기화한다.
    - AC-9 · 3배속 세 경로에서 지점 4개와 소리·흔들림 3회, 늦은 합류 0회, Chrome 복귀·오프라인·우승 우선 확인. [근거](./decisions.md#충격-표현과-설정-배치). 이벤트·오디오 19건, 경기 102건, lint·typecheck 통과.
  - Checklist:
    - [x] 정상·3배속·중간 합류·탭 복귀·카메라 전환에서 중복과 누락을 확인한다.
    - [x] 동시 충격, 동작 감소, 음소거, 탈락·우승 우선순위와 다음 라운드 정리를 검증한다.
    - [x] AC-9 · 서로 다른 프레임 간격에서 물리 틱별 효과 횟수와 세 시점의 투영 오차를 대조한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261211113244T9L4XE-arena-playback-09 경기장 설정 모달과 픽셀 음량 슬라이더
  - Date: 2026-12-12
  - Acceptance:
    - FR-4·5·7과 AC-4·5·7의 기존 관전 설정을 톱니바퀴 버튼 하나로 열고, 일반 탭의 동작 줄이기와 사운드 탭의 무음·음량을 즉시 조절한다.
    - AC-4·5·7 · [모달·음량 바 검증](./decisions.md#경기장-설정-검증). Chrome 360·1280·1440px·회전, 모션 설정, 터치, 키보드, 초점과 재생 연속성 통과. lint·typecheck·효과 9건·경기 102건 통과.
  - Checklist:
    - [x] 제공된 (8) 설정 시안의 분류·옵션 패널과 노란 강조색을 블랙 픽셀 테마로 구현한다. 좁은 화면, 포커스 복원, Esc와 바깥 클릭, 경기 연속성을 확인한다.
    - [x] 공용 음량 바를 눈금과 각진 손잡이로 꾸미고 0·1·50·99·100, 키보드·터치, 무음 복원, OS 동작 감소 우선 및 디자인 예시를 검증한다.
  - Docs:
    - docs:designs/design-system.md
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

- 2026-12-12 사용자가 경기장 구현 `ee4e05c`과 검증 결과를 확인한 뒤 A로 구현을 승인했다. main 스쿼시 병합 승인은 별도 단계에서 받는다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm lint` | 2026-12-12 | PASS · ESLint |
| `pnpm typecheck` | 2026-12-12 | PASS · Next 타입 생성과 tsc |
| `pnpm build` | 2026-12-12 | PASS · 배포 빌드와 경주 워커 |
| `pnpm test:auth` | 2026-12-12 | PASS · 2건 |
| `pnpm test:props` | 2026-12-12 | PASS · 17건 |
| `pnpm test:race` | 2026-12-12 | PASS · 95건 + 워커 8건 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts` | 2026-12-12 | PASS · 9건 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-12 | PASS · 공용 문서 분류 |
| `next start (로컬 격리 환경)` | 2026-12-12 | PASS · /arena 및 현재 상태 200, 개발 전용 두 경로 404 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:ce7052106c4706e50663e38ae38d96ffcaa841633bec49f5c682cf48e2a9b0f9 -->
