# Tasks: local-dev-tools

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
- **브랜치**: `feat/261217011932V7G6EB-local-dev-tools`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261217011932V7G6EB-local-dev-tools/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 초기화·미송출·시계 복원·랭킹 경계 보강
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 8414ed65596b33ee40b5c1abe21fdadb2ee1f045
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: ce6b054e0f76121df82d9414c7d361b496a753e9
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

- [DONE][PRD-AUTH-ACCESS] T-261217011932V7G6EB-local-dev-tools-01 로컬 경계와 접이식 패널
  - Date: 2026-12-17
  - Acceptance:
    - FR-1 / AC-1 · 360·1440px에서 접기·이동·단축키를 확인하고 비활성·외부 Origin·다른 DB·운영에서 접근 및 쓰기 0건을 확인
  - Checklist:
    - [x] 루프백 전용 실행과 DB 식별, 공통 레이아웃 및 상태 표시
    - [x] 운영 청크와 Host·Origin·CSRF·DB 오류별 무변경
    - [x] 계획 검증표 01 실행과 결과 기록
  - Docs:
    - docs:prd/local-dev-tools.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-AUTH-ACCESS] T-261217011932V7G6EB-local-dev-tools-02 테스트 계정 로그인과 전환
  - Date: 2026-12-17
  - Acceptance:
    - FR-2 / AC-1 · Google 없이 일반·관리자 전환 후 /admin 404·200과 관리자 쓰기 권한을 대조하고 이전 쿠키 재사용을 거절
  - Checklist:
    - [x] Better Auth 세션 발급·폐기, 신규·기존 테스트 계정 선택과 관리자 재검사
    - [x] 개발 모드 종료와 이전 세션 폐기 검증
    - [x] 계획 검증표 02 실행과 결과 기록
  - Docs:
    - docs:prd/authentication-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-BETTING] T-261217011932V7G6EB-local-dev-tools-03 포인트와 프로필 편집
  - Date: 2026-12-17
  - Acceptance:
    - FR-3 / AC-1 · 잔액 0·1·10·30P 및 구매 전후 원장과 소유권을 새로고침 후 대조하고 음수·중복·다른 계정 변경을 차단
  - Checklist:
    - [x] 잔액 설정·증감과 개인 장착 편집, 실제 상점 연동
    - [x] 계획 검증표 03 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261217011932V7G6EB-local-dev-tools-04 가상 관중 등록과 좌석
  - Date: 2026-12-17
  - Acceptance:
    - FR-4 / AC-2 · 두 창에서 기존 대비 30명 증가와 가득 찬 좌석의 본인 우선, 중복 제외, 퇴장 후 원래 집계를 확인
  - Checklist:
    - [x] 랜덤 계정 풀·연결 수명·즉시 및 순차 입퇴장 구현
    - [x] 퇴장 후 기존 거래와 소유권 보존 검증
    - [x] 계획 검증표 04 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-POINT-BETTING] T-261217011932V7G6EB-local-dev-tools-05 베팅 분포와 예약
  - Date: 2026-12-17
  - Acceptance:
    - FR-5 / AC-2 · 30명 중 20명 실행 후 계정별 첫 접수·원장 20건과 풀 합계, 마감·잔액 부족·중복 거절을 검증
  - Checklist:
    - [x] 고정·랜덤·전액 및 집중·제외·직접 분포, 다음 경기 예약
    - [x] 인원 부족 시 계정 미보충 확인
    - [x] 계획 검증표 05 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-ENGAGEMENT] T-261217011932V7G6EB-local-dev-tools-06 일반 응원과 야유
  - Date: 2026-12-17
  - Acceptance:
    - FR-6 / AC-2 · 두 창의 발신자·대상·문구를 대조하고 동시·순차·3초 제한·탈락 거절을 확인
  - Checklist:
    - [x] 구역·인원·복수 생존 대상·베팅 대상과 비율 및 전송 간격
    - [x] 계획 검증표 06 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-GOLDEN-CHEER] T-261217011932V7G6EB-local-dev-tools-07 황금 확성기
  - Date: 2026-12-17
  - Acceptance:
    - FR-7 / AC-2 · 같은 구역 10명과 세 구역 동시 실행에서 노출·10P 차감·미송출 반환·재신청 거절과 야유 제외를 검증
  - Checklist:
    - [x] 전용 네 문구 선택·랜덤 및 구역별 대기 연결
    - [x] 계획 검증표 07 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-MARQUEE] T-261217011932V7G6EB-local-dev-tools-08 전광판과 모의 검수
  - Date: 2026-12-17
  - Acceptance:
    - FR-8 / AC-2 · 10건 신청 시 30P씩 30초 순서, 대기 취소 반환 및 검수 지연·거절·오류 시 미결제와 실제 호출 0건 확인
  - Checklist:
    - [x] 고정 문구 묶음, 검수 모드와 신청 순서·취소 연동
    - [x] 명시적 선택과 모의 승인 캐시 분리, 대역 호출 수 검증
    - [x] 계획 검증표 08 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-ENGAGEMENT] T-261217011932V7G6EB-local-dev-tools-09 자동 참여와 프리셋 실행기
  - Date: 2026-12-17
  - Acceptance:
    - FR-9 / AC-2 · 일반 경기장의 30명·20건과 새로고침·다중 탭·중지·재시작 후 중복 및 누수 부재 확인, 데이터 프리셋 완성은 12번
  - Checklist:
    - [x] 성향과 확률, 중지·재개, 경기장·응원·광고 프리셋과 데이터 프리셋 연결점
    - [x] 정지·재개와 중지·재시작 후 예약 키 검증
    - [x] 계획 검증표 09 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261217011932V7G6EB-local-dev-tools-10 서버 전체 경기 시계
  - Date: 2026-12-17
  - Acceptance:
    - FR-10 / AC-3 · 두 창과 신규 창의 마감·재생·예약·정산 일치, 정지 중 실제 시각 경과 및 준비 미완료 이동 거절 확인
  - Checklist:
    - [x] 공유 시각·단계 이동·정지·재개·배속을 서버 및 클라이언트에 연결
    - [x] 고정 시각 40초에서 2배속 5초 후 50초 및 일반 모드 복귀 확인
    - [x] 계획 검증표 10 실행과 결과 기록
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261217011932V7G6EB-local-dev-tools-11 조건 지정과 경기 재현
  - Date: 2026-12-17
  - Acceptance:
    - FR-11 / AC-3 · 동일 버전 두 경기의 순위·탈락 틱을 비교하고 두 예외에서 반환 한 번과 다음 경기 정상 진행 확인
  - Checklist:
    - [x] 트랙·출전자·시드 예약과 강제 취소·전원 탈락
    - [x] 계획 검증표 11 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-ACHIEVEMENTS] T-261217011932V7G6EB-local-dev-tools-12 수집품과 전적 데이터 준비
  - Date: 2026-12-17
  - Acceptance:
    - FR-12 / AC-4 · 조건 직전에서 실제 한 번 지급·회수·재조회와 테스트 계정 랭킹, 전체 12종 프리셋 결과 확인
  - Checklist:
    - [x] 업적·출석·연승·연패·구매·랭킹 준비와 데이터 프리셋 완성
    - [x] 계획 검증표 12 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-RACE-CYCLE] T-261217011932V7G6EB-local-dev-tools-13 장애 주입과 복구
  - Date: 2026-12-17
  - Acceptance:
    - FR-13 / AC-4 · 하나씩 재현·해제 후 재접속 및 세션 재발급을 확인하고 유실된 베팅 응답 재시도에 원장 한 건만 유지
  - Checklist:
    - [x] SSE 차단·지연·응답 유실·리플레이 실패·세션 만료·검수 장애의 범위 지정
    - [x] 복합 장애 일괄 해제와 타 세션 불변 확인
    - [x] 계획 검증표 13 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-14 진단과 이벤트 로그
  - Date: 2026-12-17
  - Acceptance:
    - FR-14 / AC-4 · 한도 초과 시 오래된 기록 제거, 구독 종료, 실패 원인 및 비밀·개인정보 비노출 확인
  - Checklist:
    - [x] 서버 결과와 클라이언트 SSE·시차·음향·FPS 진단을 필터로 연결
    - [x] 만료·재시작 뒤 장애 해제와 로그 한도 확인
    - [x] 계획 검증표 14 실행과 결과 기록
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-15 초기화와 통합 회귀 검증
  - Date: 2026-12-17
  - Acceptance:
    - FR-15 / AC-4 · 폐기 가능한 DB·리플레이에서 미정산 차단·타 계정 보존·1라운드 재시작·기본 레이서 유지, 전체 AC와 운영 404 재검증
  - Checklist:
    - [x] 부분·전체 초기화, 실행기 중단·재개와 안전 확인, 운영 차단 재점검
    - [x] 부분 초기화 보존 범위와 세 지점 중단·복구·재실행 검증
    - [x] 계획 검증표 15 실행과 결과 기록
  - Docs:
    - docs:prd/local-dev-tools.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-16 개발 도구 전체 탭에 경기장 픽셀 UI 적용
  - Date: 2026-12-17
  - Acceptance:
    - FR-1 · 모든 탭의 선택 메뉴·입력·숫자·버튼·스크롤 영역에 경기장 픽셀 스타일을 적용하고 모바일·키보드·기존 명령 동작을 보존한다.
  - Checklist:
    - [x] 기존 PixelSelect와 공용 픽셀 UI, Galmuri, 테마 토큰을 사용해 브라우저 기본 컨트롤을 교체하고 개발 패널의 제목·탭·그룹·상태 표시와 경고를 정돈한다.
    - [x] 긴 목록과 다중 선택, 포커스·Escape·터치·비활성·오류·스크롤바·잘림을 360px·1440px에서 확인하고 typecheck, test:race, 운영 패널 비노출을 검증한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-17 관리자 로그와 집계에서 가상 관중 원장 거래 지원
  - Date: 2026-12-17
  - Acceptance:
    - 가상 관중 닉네임과 거래를 표시하고 미등록 유형에도 조회를 유지하며 개발 조정과 게임 발행을 분리한다.
  - Checklist:
    - [x] 관리자 로그·포인트 내역 분류와 총계·필터를 보완하고 원장 불변성을 보존한다.
    - [x] 혼합 원장의 조회·잔액·분류를 확인하고 typecheck 및 관리자 회귀 검증을 실행한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-18 공유 게임 시계와 재시작·장기 이동
  - Date: 2026-12-17
  - Acceptance:
    - AC-3 · 공유 게임 시계와 재시작·장기 이동 동작을 검증하고 운영 환경과 인증의 실제 시간을 유지한다.
  - Checklist:
    - [x] KST 시각·시차 표시와 1시간·1일·7일·다음 달 이동을 구현하고 현재 경기 한 번 정산 후 다음 편성 및 중단 복구 확인
    - [x] 재시작·부분/전체 초기화, 실행 모드 전환과 기존 영수증 불변을 검증하고 경기 시계 설명 갱신
    - [x] typecheck, test:race와 관련 기능 회귀 및 로컬 통합 검증
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-19 포인트와 활동·보상의 게임 시각 통합
  - Date: 2026-12-17
  - Acceptance:
    - AC-3 · 포인트와 활동·보상의 게임 시각 통합 동작을 검증하고 운영 환경과 인증의 실제 시간을 유지한다.
  - Checklist:
    - [x] 공통 서버 시각으로 베팅·지급·정산·출석·구제·상점·업적·랭킹·닉네임·개발 조정 및 기간 표시 일치
    - [x] 자정·주·월·7일 경계, test:auth·wallet·betting과 기존 원장 보존 확인
    - [x] typecheck, test:race와 관련 기능 회귀 및 로컬 통합 검증
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-20 전광판과 관중 반응의 시간 기준 통합
  - Date: 2026-12-17
  - Acceptance:
    - AC-3 · 전광판과 관중 반응의 시간 기준 통합 동작을 검증하고 운영 환경과 인증의 실제 시간을 유지한다.
  - Checklist:
    - [x] 일반 응원·야유·확성기·광고와 대기열을 게임 시각에 연동하고 외부 한도와 SSE 연결은 실시간 유지
    - [x] 탈락 정지·배속, 무료 반응과 광고 65초 이동 결과를 SQL·브라우저로 확인
    - [x] typecheck, test:race와 관련 기능 회귀 및 로컬 통합 검증
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261217011932V7G6EB-local-dev-tools-21 관리자 로그 시각 일치와 자동 갱신
  - Date: 2026-12-17
  - Acceptance:
    - AC-3 · 관리자 로그 시각 일치와 자동 갱신 동작을 검증하고 운영 환경과 인증의 실제 시간을 유지한다.
  - Checklist:
    - [x] 관리자 기록·조회 상한 통일과 5초 자동 갱신 토글, 필터·읽던 위치·권한 보존, 로컬 사용 안내 갱신
    - [x] +78초 시차에서 10건 즉시 조회와 정지 중 기록, 운영 회귀와 전체 검증 확인
    - [x] typecheck, test:race와 관련 기능 회귀 및 로컬 통합 검증
  - Docs:
    - docs:prd/local-dev-tools.md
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

2026-12-17 · 사용자 A로 17개 태스크의 구현 결과(ab34e246e732a2326c8536d482a51dd89296c3bc)를 승인했다. 로컬 병합은 별도 승인 대상이다.

2026-12-17 · 사용자 A로 공통 게임 시계까지 포함한 21개 태스크의 구현 결과(63770d635692beb191e5b8aef7f0c43101a8ac8e)를 승인했다. main 병합은 별도 승인 대상이다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-17 | PASS  |
| `pnpm typecheck` | 2026-12-17 | PASS  |
| `pnpm build` | 2026-12-17 | PASS  |
| `pnpm test:auth` | 2026-12-17 | PASS 7 |
| `pnpm test:props` | 2026-12-17 | PASS 33 |
| `pnpm test:race` | 2026-12-17 | PASS 446 |
| `pnpm test:wallet` | 2026-12-17 | PASS 41 |
| `pnpm test:betting` | 2026-12-17 | PASS 6 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

전체 회귀 · pnpm lint, typecheck, build, test:auth 7, test:props 33, test:race 437+9, test:wallet 41, test:betting 6 모두 통과. 자동 테스트 533건. 실제 유료 API와 외부 OAuth 호출은 제외했다.
