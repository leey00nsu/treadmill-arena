# Tasks: ui-continuity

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
- **브랜치**: `feat/261216041619S946JY-ui-continuity`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261216041619S946JY-ui-continuity/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 세션 경합과 모달, 응원 겹침, 공용 문서 수정
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: b6afcd9d75e4f40ead23b4a4d96137aed54b506e
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 9f537285f14512922e9d670786fb9f47ed8a2b11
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

- [DONE][PRD-UI-LANDING] T-261216041619S946JY-ui-continuity-01 공통 헤더 유지와 계정 전환
  - Date: 2026-12-16
  - Acceptance:
    - AC-1 일반 이동과 이력 탐색에서 문서·배너 노드가 유지되고 최신 계정만 보인다.
  - Checklist:
    - [x] 코드 변경 전 측정 절차 실행, 계정 A→B·복원·배포 재개 중 개인 데이터 노출 검사
    - [x] 공개 경로 셸과 계정 슬롯 분리, 게스트 및 계정 변경과 SSE 해제 검증
  - Verification: pnpm lint, typecheck, test:auth 7/7 통과. Chrome 6회에서 문서 1개와 배너 동일성·이동 0px, SSE 최대 1개와 이탈 시 0 확인. 지연 세션 19개 시나리오 1306프레임 노출 0건. 배포 인계와 pageshow는 모의 실행. 코드 변경 전 18회 기초 측정은 D001 참조.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216041619S946JY-ui-continuity-02 공통 설정과 첫 조작 효과음
  - Date: 2026-12-16
  - Acceptance:
    - AC-2 무음·효과음 0 외의 유효 조작마다 한 번 재생하고 경기 전용 소리는 이탈 시 끝난다.
  - Checklist:
    - [x] 첫 입력·방향키와 무음 조작별 실제 소스 시작 건수 검증
    - [x] 오디오 수명 분리, 활성화 지연과 중복 회귀 테스트, 키보드·탭 이동 검증
  - Verification: pnpm lint·typecheck, pixel-effects 및 race-arena-audio·race-audio-mixer 66건 통과. Chrome 첫 조작·포털·키보드·지연·실패·경기장 이탈·무음·효과음 0 소스 시작/중지 확인. 실제 청취 평가는 제외.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-SHOP] T-261216041619S946JY-ui-continuity-03 상점의 광고 진입 제거
  - Date: 2026-12-16
  - Acceptance:
    - AC-3 상점은 상품과 보관함만 남고 광고 신청·목록·취소는 경기장에서 유지한다.
  - Checklist:
    - [x] 주문 접수·취소 응답 유실 후 주문과 원장 대조
    - [x] 광고 관련 렌더·조회 제거와 기존 주문 경로 검증
  - Verification: lint·typecheck·diff 검사, tsx --conditions=react-server --test tests/collection.test.ts tests/marquee-shop.test.ts 13/13. 상점 광고 요청 0건. 모의 심사 후 응답 유실·재시도시 주문 1건, 30P 차감·환급 각 1건, 베팅 5P 차감 1건. 1440·390·320px 및 확대 확인.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-AUTH-ACCESS] T-261216041619S946JY-ui-continuity-04 로그인과 스크롤 픽셀 스타일 통일
  - Date: 2026-12-16
  - Acceptance:
    - AC-4·5 스크롤 누락을 해소하고 로그인 대기와 실패 복귀에서도 공통 디자인과 포커스를 유지한다.
  - Checklist:
    - [x] 모바일·확대와 접근성 트리, 포털 테마 확인
    - [x] 스크롤 전수 점검과 로그인 모달의 오류·재시도·닫기 검증
  - Docs:
    - docs:prd/authentication-overview.md
  - Verification: lint·typecheck·test:auth 7/7과 diff 검사 통과. Chrome 1440·390·320px 및 2배 확대에서 로그인 실패·재시도·Esc·초점·스크롤 확인. 확성기 터치 149px, 배경 0. 관리자 CSS 검사만 수행, 실제 Google과 실기기 제외.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216041619S946JY-ui-continuity-05 경기장 패널 고정과 단계별 표시
  - Date: 2026-12-16
  - Acceptance:
    - AC-6 초기 경계 이동 0 CSS px 목표와 상태별 안내, 동작 줄이기를 검증한다.
  - Checklist:
    - [x] 가짜 0·재연결·거래 응답 유실·로딩 안내 및 경계 위치 측정
    - [x] 측정 전후 비교, 느린 첫 로드와 재연결·거래 보호 검증
  - Verification: 빌드·lint·typecheck·전환과 동기화 14건, 18회 측정, 계정 슬롯 44px와 모션 축소·재연결·거래 유실 검증 통과. D001 중간 측정 참조.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-TRACK-CONDITIONS] T-261216041619S946JY-ui-continuity-06 게임 안내 레이어와 트랙 도움말
  - Date: 2026-12-16
  - Acceptance:
    - AC-7·8 결과를 본인 표시가 덮지 않고 다섯 트랙 설명이 포인터·터치·키보드에서 동작한다.
  - Checklist:
    - [x] 최종 측정과 결과 겹침 캡처, 트랙 도움말 키보드·터치 검증
    - [x] 겹침·모달 조작과 모바일 툴팁 검증 후 PRD·디자인 시스템의 8개 변경 사항 동기화
    - [x] 디자인 시스템과 공통 UI, token/theme, Storybook/workbench 설치 여부와 /dev/design 영향을 확인하고 변경된 예시를 검증한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: pnpm lint·typecheck·diff 검사와 docs-audit·지정 테스트 29건 통과. 모의 경기로 우승·카운트다운·전원탈락·무효 겹침 12건, 4개 화면 폭의 도움말, 2배 확대·모달 및 /dev/design 확인. 최종 프로덕션 18회 측정 누락 0회·이동 0px. 공통 UI 문서와 PRD 반영.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261216041619S946JY-ui-continuity-07 비로그인 전용 익명 관중과 홈 내 자리 버튼 제거
  - Date: 2026-12-16
  - Acceptance:
    - 게스트만 반투명 사람 실루엣을 쓰며 계정 기본 헬멧과 수집품은 그대로다. 홈의 내 자리 버튼은 모든 경우 숨긴다.
  - Checklist:
    - [x] SSE 로그인 전환, 3D 관중·좌석 확인창·홈 접근성 트리 및 장착 불가 검증
    - [x] PRD와 디자인 규칙을 동기화하고 공통 UI, token/theme, /dev/design 예시 영향 및 검증 결과를 확인한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: 지정 테스트 63개 및 lint·typecheck 통과. Chrome 1440·390·320px 로그인 전환·재접속·다중 탭·홈, 인증 대기·외형 로딩 실패·200% 상당·디자인 화면 확인. 숨김 복귀는 가시성 이벤트 모의. 익명 구매·수집·장착 각각 400, 장비·보상·원장 불변.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216041619S946JY-ui-continuity-08 트로피 정렬과 경기 문구 배경 제거 및 물음표 아이콘 교체
  - Date: 2026-12-16
  - Acceptance:
    - 트로피와 글자의 중심을 맞추고 경기 연출의 검정 박스를 제거한다. 트랙 도움말은 Pixelarticons circle-question을 사용한다.
  - Checklist:
    - [x] 캡처와 좌표 비교, 응원 겹침, 키보드와 터치 및 라이선스 검증
    - [x] PRD와 디자인 규칙을 동기화하고 공통 UI, token/theme, /dev/design 예시 영향 및 검증 결과를 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: Chrome 320·390·1440px 및 확대에서 트로피 중심 최대 0.008px, 글자 영역 0.704px. 연출 28건 박스·침범·이탈 0, 강제 겹침 12·디자인 예시 20·다섯 도움말 입력 확인. 공간 부족 시 나·호버 라벨만 일시 숨김. SVG 일치, 테스트 124개와 lint·typecheck·문서 감사 및 diff 검사 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-UI-ARENA] T-261216041619S946JY-ui-continuity-09 전체 화면 텍스트 가로·세로 정렬 검수와 교정
  - Date: 2026-12-16
  - Acceptance:
    - 홈·경기장·도감·상점·랭킹·프로필·업적·관리자 및 모달의 모든 앱 소유 텍스트를 용도에 맞게 정렬한다.
  - Checklist:
    - [x] 텍스트·아이콘·버튼·네임태그·HUD·3D 전광판·표·입력·팝업을 데스크톱·모바일·확대·긴 문구 상태에서 실측하고 교정한다.
    - [x] PRD와 디자인 규칙을 동기화하고 공통 UI, token/theme, /dev/design 예시 영향 및 검증 결과를 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: Chrome 320·390·1440px 및 200%에서 공통 UI와 페이지·관리자·전광판 중심 오차 1px 이내, 랭킹 표 정렬 및 기준선 0px, 문서 가로 초과 0. [화면별 측정](artifacts/alignment.txt). 긴 값·오류 일부 모의. 인증 7·전광판과 경기 전환 9개 및 lint·typecheck·diff 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-TRACK-CONDITIONS] T-261216041619S946JY-ui-continuity-10 기본 트랙 유지와 특수 트랙 4종의 벨트 재질·레일 조명 변경
  - Date: 2026-12-16
  - Acceptance:
    - 경기장과 홈의 기본 트랙은 기존 그대로 유지하고 특수 트랙 4종의 벨트 전면과 레일만 구분한다. 미끄러운 트랙에는 얼음 결이 드러난다.
  - Checklist:
    - [x] 동일 조건에서 [기존 기본 트랙](artifacts/standard.png)과 비교하고 각 특수 트랙에서 기본으로 복귀한 뒤 기존 차선·표식·속도별 점등까지 복원되는지 검증한다.
    - [x] 프리셋별 색·무늬·조명, 정면·탑뷰·추적 가독성과 라운드 전환, 물리 설정과 배율 불변 검증
    - [x] PRD와 디자인 규칙을 동기화하고 공통 UI, token/theme, /dev/design 예시 영향 및 검증 결과를 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Verification: 카메라·전환 15개, lint·typecheck·build·전체 464개 및 문서 감사 통과. 3시점·홈·저채도·모바일·확대, UV·조명·표면 복귀·자원 해제·고정 리플레이 7시점·물리와 카메라 불변 확인. 일반 18회와 배포 안내 6회 경계 이동 0px. 상세는 D002.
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
| `pnpm lint` | 2026-12-16 | PASS  |
| `pnpm typecheck` | 2026-12-16 | PASS  |
| `pnpm build` | 2026-12-16 | PASS  |
| `pnpm test:auth` | 2026-12-16 | PASS 7 |
| `pnpm test:props` | 2026-12-16 | PASS 33 |
| `pnpm test:race` | 2026-12-16 | PASS 370 + 9 |
| `pnpm test:wallet` | 2026-12-16 | PASS 41 |
| `pnpm test:betting` | 2026-12-16 | PASS 4 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts tests/race-arena-audio.test.ts tests/race-audio-mixer.test.ts` | 2026-12-16 | PASS 66 |
| `pnpm exec tsx --conditions=react-server --test tests/collection.test.ts tests/marquee-shop.test.ts` | 2026-12-16 | PASS 13 |
| `pnpm exec tsx --test tests/race-arena-transition.test.ts tests/race-arena-sync.test.ts` | 2026-12-16 | PASS 14 |
| `pnpm exec tsx --test tests/race-audience.test.ts tests/race-arena-events.test.ts` | 2026-12-16 | PASS 29 |
| `pnpm exec tsx --test tests/race-stream.test.ts tests/race-audience.test.ts tests/race-landing.test.ts` | 2026-12-16 | PASS 63 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts tests/race-arena-events.test.ts` | 2026-12-16 | PASS 54 |
| `pnpm exec tsx --test tests/race-arena-camera.test.ts tests/race-arena-transition.test.ts` | 2026-12-16 | PASS 15 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

[비교 보고서와 로컬 구현 화면](artifacts/change-report.html#verified) · [측정 기준과 한계](decisions.md) · Chrome 일반 18회와 업데이트 안내 6회에서 패널 누락 0회, 최대 경계 이동 0 CSS px.

- 2026-12-16 구현 결과 및 비교 화면 공유 후 사용자 A로 구현 승인. 로컬 병합은 별도 승인 대상.
