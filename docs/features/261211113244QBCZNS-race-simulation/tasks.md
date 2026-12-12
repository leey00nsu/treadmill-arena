# Tasks: race-simulation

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
- **브랜치**: `feat/261211113244QBCZNS-race-simulation`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113244QBCZNS-race-simulation/artifacts/fall-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 순위·이벤트 일관성과 동시 탈락 우승자 표시 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 837675825fc6f0f81a6796571fe198cac73cc6ae
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: c8bc7c12faab8ca92e580316950a0b9e463bfae2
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

- [DONE][PRD-TRACK-CONDITIONS] T-261211113244QBCZNS-race-simulation-01 Rapier 트랙과 연장·순위 물리 코어
  - Date: 2026-12-12
  - Acceptance:
    - AC-1·AC-2. 카탈로그 프롭으로 5종 트랙을 실행하며 재실행 결과가 일치한다.
    - 고정 틱 예시에서 60초 경계, 마지막 생존, 동시 탈락, 상한과 시드 동률에 대해 고유 순위를 반환한다.
    - 확인 결과 · 시드 42, 카탈로그 8종(난투전 10종)에서 다섯 트랙의 전체 출력이 재실행과 일치했다. STANDARD 3275, STEEP_INCLINE 3090, HIGH_SPEED 1927, BRAWL 3278, SLIPPERY 3280 틱에 종료했다.
    - 확인 결과 · 접촉한 프롭은 벨트 구동을 받고 공중 프롭은 중력으로 움직였다. 실제 연장 경주는 3600틱에 진입해 3654틱에 마지막 한 종으로 끝났다. 규칙 검사는 동시 탈락, 생존, 시드 동률, 5400틱 상한과 HUD 연장 램프를 확인했다.
    - 확인 결과 · 극단 크기의 유한 회전 입력도 단위 쿼터니언으로 보정했다. 20Hz 프레임에는 시각·HUD·출전자 순서 자세가 포함되며 탈락은 정확한 틱으로 표현한다.
  - Checklist:
    - [x] 트랙 프리셋과 60Hz Rapier 접촉·벨트 구동을 구현한다.
    - [x] 탈락·연장·FR-2 순위 및 원본 프레임·HUD 데이터를 구현한다.
    - [x] 실제 물리 5종과 고정 틱 테스트를 실행하고 다음 태스크의 입출력을 정리한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113244QBCZNS-race-simulation-02 20Hz 바이너리 리플레이와 관전 시간 변환
  - Date: 2026-12-12
  - Acceptance:
    - AC-3. 20Hz 양자화·Gzip 왕복, 손상 입력 거부, 시작·추가 종료 틱, 위치·회전 오차를 검증한다.
    - 정규 구간과 연장 3배속의 위치·HUD·탈락 시간이 같은 물리 시각을 가리킨다.
    - 확인 결과 · 독립 바이트 예제와 Node Gzip·웹 API 왕복이 일치했다. Gzip CRC 오류, 길이 위조, 해제 크기 초과와 인코딩 범위 밖 수치를 거부했다. 비압축 입력은 구조만 검사한다. 3의 배수가 아닌 마지막 틱도 보존했다.
    - 확인 결과 · 물리 틱 0~5400 전체에서 관전 시간 왕복이 일치했다. 75초와 90초는 관전 65초와 70초다. 각 종료 1μs 전에는 해당 틱에 도달하지 않았다.
    - 확인 결과 · 5종 트랙 41,844개 자세의 최대 위치 오차 8.557mm 미만, 최대 회전 오차 0.003302° 미만. [측정 기록](./artifacts/performance/codec-final.txt)
  - Checklist:
    - [x] 노드 인코더와 웹 디코더에 버전·길이·양자화 계약을 구현한다.
    - [x] 60초 이후의 관전 시간 매핑을 구현하고 물리 출력 왕복 경로를 검증한다.
    - [x] 수치·타임라인·손상과 압축 해제 한도의 회귀를 검증한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-STACK] T-261211113244QBCZNS-race-simulation-03 서버 워커 진입점과 경주·압축 측정
  - Date: 2026-12-12
  - Acceptance:
    - AC-1·AC-4. 일반 Node 컴파일 워커에서 성공·오류·조기 종료·시간 제한 뒤 재호출을 검증한다.
    - 대표 8·10종과 연장 포함 경주에서 물리 실행·전체 워커·압축 크기를 재현 가능하게 측정하고 모든 Feature 검사를 통과한다.
    - 수동 확인 · 일반 Node로 컴파일한 서버에서 5개 프리셋과 벽돌 두 개를 선두에 놓은 경주를 실행했다. 결과 JSON과 Gzip을 파일로 저장해 다시 읽었다. 출전자 순서·종료 틱·관전 시간·마지막 프레임과 이벤트가 일치했다. 벽돌 경주는 물리 3654틱, 관전 60.3초에 끝났다.
    - 브라우저 확인 · Aside에서 측정용 0.05m/s 경주의 1801프레임을 디코딩했다. 관전 60·65·70초에 각각 3600·4500·5400틱과 6·12·18°가 표시됐다. 72초에도 마지막 자세와 탈락 4건을 유지했고 CRC가 손상된 Gzip을 거부했다.
    - 격리 워커에서 정상, 잘못된 입력, 인코딩 실패, 조기 종료, 시간 초과와 메시지 경합을 검증했다. 각 실패 후 재호출했다. 워커 종료와 타이머·리스너 정리를 확인했다.
    - 대표 경주와 상한 실험에서 새 워커·별도 프로세스 각각 5회 결과와 압축 바이트가 일치했다. 난투전 물리 시간은 각각 1회씩 목표를 초과했다. [측정값과 조건](./decisions.md#performance-evidence)
  - Checklist:
    - [x] 워크스페이스 전용 컴파일과 서버 호출·정리를 연결한다.
    - [x] 워커 회귀 및 전체 자동 검사를 등록하고 대표 성능·크기를 측정한다.
    - [x] 승인된 연장 규칙을 PRD에 기록하고 워커·러닝타임·리플레이 공용 개요를 추가한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113244QBCZNS-race-simulation-04 개발용 3D 경주 프리뷰와 리플레이 조작
  - Date: 2026-12-12
  - Acceptance:
    - AC-5. 개발 환경의 /dev/race에서 5종 트랙을 선택해 실제 서버 경주를 다시 계산하고 기본 GLB와 벨트를 3D로 재생한다. 배포 환경의 화면과 실행 요청은 404다.
    - AC-6. 재생·일시정지·배속·탐색, 카메라와 콜라이더 표시, 탈락 순위와 우승 결과가 동일한 관전 시간을 따른다.
    - 2026-12-12 · 개발 GET 및 5개 프리셋·연장 POST 200, 잘못된 입력 400·외부 출처 403, 운영 GET 및 동일 POST 404. 390px과 1280px에서 실제 GLB 표시와 화면 폭을 확인했다.
    - 브라우저에서 다시 보기의 추가 POST 0건, 재계산 1건, 캔버스 1개를 확인했다. 멈춘 상태에서 드래그·휠·복귀·콜라이더 전환 후에도 시각과 순위가 같았다. 배속 3종과 키보드 탐색을 실행했다.
    - 초기 구현의 연장 예시는 60초 이후 다음 틱까지 관전 1/180초가 걸렸다. 3715틱 벽돌 우승과 기본 3275틱 콜라 캔 우승에서 8종 전체 순서가 워커 출력과 같았다. 한 틱 뒤로 이동하면 우승과 마지막 탈락이 사라지고 처음으로 이동하면 8종이 복원됐다.
    - 브라우저에서 POST·GLB·Gzip 실패를 각각 주입하고 오류 표시와 재시도 성공, WebGL 2 미지원 안내를 확인했다.
  - Checklist:
    - [x] 기본 카탈로그와 기존 워커를 연결하고 개발 환경에서만 허용한 입력으로 실행한다.
    - [x] Three.js로 실제 모델·트랙·콜라이더를 표시하고 재생 시간과 카메라를 제어한다.
    - [x] 브라우저에서 트랙 교체, 탐색, 연장·결과, 실패와 재시도를 검증하고 운영 빌드의 접근 차단을 확인한다.
  - Docs:
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-TRACK-CONDITIONS] T-261211113244QBCZNS-race-simulation-05 실제 벨트 가속과 프롭의 구름·반동·탈락 흐름 및 관전 구도 튜닝
  - Date: 2026-12-12
  - Acceptance:
    - FR-1·2 및 AC-1·2. 고정 시드 기본 경주에서 벨트가 가속하고, 여러 프롭이 실제로 구르고 방향을 바꾸며 경주 도중 여러 시점에 걸쳐 탈락한다. 다섯 트랙의 차이, 결정론과 연장 순위를 보존한다.
    - FR-3~5, AC-3~6. 재생 화면은 실제 트랙과 시간·속도·경사 및 양쪽 경계를 표현한다. 카메라가 벨트 이동을 상쇄하지 않으며 탐색과 재생이 일치한다.
    - 시드 42에서 기본 경주 첫 탈락 5.98초, 마지막 52.47초. 20초에 5종 생존. 8종 모두 방향을 바꿨다. [트랙별 결과와 반복 측정](./decisions.md#motion)에서 5종 트랙·대표 입력·상한·오차를 확인했다.
    - Aside 브라우저에서 390×844와 1160×760으로 화면을 확인하고 5개 트랙의 GLB 8·10개를 재생했다. 4.31초에 2.29m/s·1°, 39.10초에 7m/s·5.30°로 벨트와 조명이 변했다. 일시정지 후 카메라 조작·복귀와 콜라이더 전환 시 시각·순위 유지, 배속 0.5·1·2배 전환, 다시 보기 추가 요청 0건, 다시 계산 1건을 확인했다.
    - 기본 3148틱 청테이프, 연장 예시 시드 45의 4357틱 수박 우승과 두 경기 전체 순위가 서버 POST 결과와 일치했다. 3599~3601틱에서 관전 59.9833→60→60.0056초, 4357틱 64.2056초에서 직전 틱으로 되감으면 마지막 탈락과 우승이 사라지고 시작 시 탈락은 0건이다.
    - GLB·서버 503 및 Gzip 손상 각각 오류에서 다시 시도 후 캔버스 하나로 복귀했고 WebGL 2 미지원 안내를 확인했다. 운영 빌드 GET·동일 출처 POST 모두 404. Aside에서 확장 기능이 붙인 data-locator-client-url 속성 관련 개발자 경고는 별도로 남는다.
  - Checklist:
    - [x] 참고 영상과 기존 리플레이의 움직임을 비교해 원인을 기록한다.
    - [x] 프리셋, 출발 배치, 접촉 구동과 관전 구도를 조정하고 경주별 이동·회전과 탈락 시각을 검증한다.
    - [x] 실제 화면과 연장·재생, 오차, 압축 크기와 워커 계산 시간을 다시 확인하고 안내를 갱신한다.
  - Docs:
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-TRACK-CONDITIONS] T-261211113244QBCZNS-race-simulation-06 트랙별 경사 고정과 정규·연장 전 구간 벨트 가속
  - Date: 2026-12-12
  - Acceptance:
    - FR-1·2, AC-1·2. 다섯 트랙 모두 시작 경사를 유지하고 벨트 속도만 정규 60초와 연장 구간 내내 증가한다. 60초 전환과 순위 규칙을 유지한다.
    - FR-3~5, AC-3~6. 물리 기록과 재생 화면의 고정 경사와 증가하는 속도가 일치한다. 3배속 연장과 탐색을 보존한다.
    - 2026-12-12 · 경주 테스트 28건 통과. 다섯 트랙의 시드 42에서 첫 1200틱 기록이 이전과 같았다. [기준 판정](./artifacts/performance/fixed-races.jsonl)과 D006에 물리·압축·오차를 기록했다.
    - Aside에서 기본 19·20·40초에 6.70·7.00·9.00m/s와 1°를 확인했다. 다른 네 트랙의 21초 속도와 각도도 일치했다. 연장 예시 시드 9에서 60초 전후 한 틱 이동, 관전 65초에 12.5m/s·1°, 5059틱 컵라면 우승 및 되감기 시 탈락 기록 초기화를 확인했다. 상한 시드 72는 5400틱에 두 종이 생존했다.
  - Checklist:
    - [x] 후속 낙하 비교에 사용할 다섯 트랙과 연장 입력의 판정·v1 기준값을 보존한다.
    - [x] 워커, 설정 응답, 테스트와 리플레이 시각별 속도·경사 기대값을 조정한다.
    - [x] 실제 5개 프리셋 및 연장 예시를 시뮬레이션해 움직임·탈락·성능과 경계 시각을 검증한다.
    - [x] 브라우저에서 가속·고정 경사·탐색·결과를 대조하고 PRD와 안내를 동기화한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-simulation-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ARCH-REPLAY] T-261211113244QBCZNS-race-simulation-07 탈락 순간의 움직임을 이어 벨트 밖으로 굴러떨어지는 과정 재생
  - Date: 2026-12-12
  - Acceptance:
    - FR-2·3·6, AC-2·3·7. 원래 탈락 틱에 순위와 생존 상태를 반영하고 이탈 자세·속도·회전에서 이어지는 낙하를 보여 준다. 생존자 물리와 결과에 영향을 주지 않는다.
    - FR-4~6, AC-5~7. 화면 아래쪽과 옆면, 동시 탈락과 마지막 탈락까지 공중에서 사라지지 않는다. 멈춤·탐색·되감기·다시 보기에서 같은 시각의 장면을 복원한다.
    - [검수 후 보완](./decisions.md#fall-review-fix). 손상된 순위와 탈락 기록의 거부, 재시도, 전원 탈락 우승 시각 표시 확인.
    - [D007 검증 결과](./decisions.md#fall-results). 가속 변경 직후와 6개 경주의 v1·원본·이벤트·순위·종료가 일치했다. 추가 동시·연속·연장·상한 사례와 120경기 879건의 착지를 확인했다.
    - 두 번째 낙하 실패와 정리, 300틱 경계, 반동 및 재진입 방지 검사 통과. 데스크톱과 모바일에서 [앞쪽 낙하](./artifacts/change-report.html#observed)·측면·일반 및 연장 결과·탐색·오류 재시도를 확인했다. 배포 빌드에서 화면과 계산 경로 모두 404였다.
  - Checklist:
    - [x] 탈락 상태를 워커에서 보존하고 생존자와 분리된 낙하 경로를 기록한다. 재생 데이터와 경기 종료 계약을 검증한다.
    - [x] 이전 단계와 동일한 입력으로 생존자·판정·종료 틱 불변을 대조하고 손상된 낙하 기록의 거부와 재시도를 확인한다.
    - [x] 두 번째 낙하에서 상한 초과·비유한 상태 실패를 재현하고 부분 전송 차단, 정리와 다음 정상 호출을 확인한다.
    - [x] 탈락 전 반동과 탈락 후 정체·안쪽 반동을 구분해 원점 재진입과 자세 불연속이 없음을 검사한다.
    - [x] 실제 모델의 이동과 회전, 부드러운 장면 전환과 종료 후 남은 낙하를 결과 화면에서 재생한다.
    - [x] 브라우저와 고정 입력으로 일반·연장·마지막 탈락을 검증하고 재측정 결과와 공용 문서를 갱신한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-simulation-overview.md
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

- 2026-12-12 · 사용자가 구현 승인 단계에서 `A`로 응답했다. Rapier 물리, 리플레이, 고정 경사와 벨트 가속, 낙하를 포함한 3D 프리뷰 및 검수 후 보완 결과(9d81e4c)를 승인했다. 로컬 병합은 별도 승인 대상이다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `pnpm exec tsx --test tests/race-physics.test.ts` | 2026-12-12 | PASS · 7개. 동일 테스트를 일반 Node 컴파일 산출물에서도 7개 통과 |
| `pnpm exec tsx --test tests/race-physics.test.ts tests/race-replay*.test.ts` | 2026-12-12 | PASS · 15개. 포맷·시각·물리 왕복 포함 |
| `pnpm lint` | 2026-12-12 | PASS · 워커 통합 포함 |
| `pnpm typecheck` | 2026-12-12 | PASS · 워커 통합 포함 |
| `pnpm build` | 2026-12-12 | PASS · Node 워커와 Next.js 앱 |
| `pnpm test:race` | 2026-12-12 | PASS · 고정 경사·가속·낙하 포함 37개 |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-12 | PASS · 공용 문서 |
| `pnpm test:auth` | 2026-12-12 | PASS · 2개 |
| `pnpm test:props` | 2026-12-12 | PASS · 17개 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:ca11392a008a8110cf0a86c33005d363ed7e19f52fb98794e6cd9d3c2237b8b8 -->
