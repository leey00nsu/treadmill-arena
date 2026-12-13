# Implementation Plan: live-landing

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113242FYEM5P
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113242FYEM5P-live-landing/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 연결 복구와 응원·장식 검사 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 7075b6928b4ce1b4fc3abef919fd7473debdaac202a556fc875320c37a3be835
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 7d2fc6101910394eac556a3f14767e8029964fb6807d1db342f8bc34a9047fc2
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 중계 | 기존 EventSource, 경기 시계와 리플레이 | 같은 경기의 단계·인원·재생 위치를 공유한다. |
| 배경 | Three.js와 기존 경기 장면 | 모델과 트랙, 60초 이후 3배속, 픽셀 표현을 유지한다. |
| 홈 | Next.js App Router, 기존 Better Auth와 픽셀 UI | 공개 HTML에 입장 링크를 먼저 제공하고 인증과 WebGL 실패를 격리한다. |

## 아키텍처

### 01 홈에서 사용할 관전 전용 중계 (AC-2~5·7)

- arena-playback 안에서 watchArena의 연결·현재 조회·시계·재생·지표 관리를 공유한다. 경기장 기본 동작은 보존한다. 홈 구독은 응원 처리와 오디오 콜백을 연결하지 않는다. 같은 탭에서 두 컨트롤러를 동시에 시작하지 않는다.
- 현재 조회와 SSE 경합 시 최신 라운드·단계를 유지하고 현재 경기의 metrics만 표시한다. 0명과 수신 전 상태를 구분한다. 끊김·숨김·pagehide·경로 이탈 시 기존 수치를 숨기고 연결, 요청, 타이머와 이전 세대 이벤트를 정리한다. 복귀 시 서버 시각을 다시 맞추고 최신 재생 지점부터 시작한다.
- 서버는 기존 /api/races/events와 /api/races/current를 사용한다. 홈에서 지갑·베팅 조회나 보상 호출을 시작하지 않는다. arenaObserver가 /arena 출처만 구제하는 조건을 유지한다. 홈의 로그인 쿠키가 있어도 구제 검사가 시작되지 않는지 확인한다.

### 02 실제 홈과 반응형 3D 배경 (AC-1~7)

- src/app/page.tsx에서 개발용 배지와 임시 제목을 교체하고 홈·경기장 이동, Google 로그인과 로그인된 계정의 로그아웃을 제공한다. 기존 세션 조회 실패의 비로그인 처리, /?login=failed 모달과 재시도, 탭 간 갱신을 유지한다. 미구현 메뉴는 노출하지 않는다. 입장 링크와 세 단계 설명은 WebGL 및 세션 성공에 의존하지 않는다.
- 홈 전용 클라이언트 컴포넌트에서 01 구독을 한 번 연결한다. 장면은 mountScene을 동적으로 불러와 정면을 기준으로 재생한다. 경기장 전용 명단·조작부·말풍선·사운드는 마운트하지 않는다. 단계별로 접수 중 대기 장면, 출발 준비, 경주, 공식 결과를 구별한다. 재생이 먼저 끝나면 확정을 기다린다. 미편성·취소·장애에는 상태를 알리고 이전 캔버스를 숨긴다. 그래픽 실패 시에도 정상 중계 수치와 이동 경로를 유지한다. 경기가 바뀌거나 화면이 사라지면 장면과 비동기 로딩을 정리한다.
- [승인 시안](./artifacts/change-report.html)의 블랙·차콜 바탕, Galmuri, PixelArt의 header·hero 로고와 PixelIcon, 두 인원 배지와 노란 입장 링크를 사용한다. 중앙 트랙 위아래로 로고와 정보를 나누고 작은 화면은 간격과 로고를 줄인다. 별도의 수박·콜라 캔 장식은 전 상태에서 제외한다. 실제 출전 데이터는 필터링하지 않는다. 동작 줄이기에서는 추가 장식 움직임을 끈다. 키보드 초점과 대비, 텍스트 단계 안내를 제공한다.

### 03 경기장 헤더와 홈 배경 (AC-8~10)

- src/app/page.tsx와 arena-playback의 기존 Header, ArenaSettings, ArenaAccount, sign-in의 AuthEntry에서 헤더 프레임과 설정·계정 표현을 공유한다. 인증은 기존 세션만 쓰며 useBets와 경기장 음향·응원 동작을 홈에 마운트하지 않는다. 로그인 실패 복귀, 계정 메뉴, 로그아웃 오류 재시도와 뒤로가기 갱신을 유지한다.
- 홈은 [수정 시안](./artifacts/landing-proposal.png) 기준으로 중앙 로고 폭을 키우고 기존 지표와 시간, 입장 링크 순서를 유지한다. 트랙 레이어에만 균일한 CSS 블러를 사용하고 가장자리 여백을 확보한다. 상하 마스크와 감광을 제거한다. 경기장 중계 바·카메라와 렌더러의 기본 표현은 그대로 둔다.
- 기존 픽셀 테마와 패널·버튼을 재사용한다. 신규 토큰과 쇼케이스 추가는 필요하지 않다. 홈과 경기장의 회귀를 확인하고 PRD·디자인 시스템·인증 설명을 함께 갱신한다.

### 04 공용 메뉴와 홈 등장 (AC-11·12)

- ArenaHeader의 단일 표시를 공용 링크 목록과 nav로 변경한다. 라벨과 경로는 한 곳에서 관리하고 현재 링크만 강조한다. 미구현 항목은 제외하고 좁은 화면은 간격·로고 폭을 조절한다.
- Home과 LandingBroadcast의 고정 요소에 CSS 이동·투명도 효과를 적용한다. 로고 28px/950ms, 인원·상태·입장은 각각 350·500·650ms 뒤에 12px/450ms로 제안한다. 시간과 연결 상태로 요소를 다시 만들지 않는다. 저장된 설정과 시스템 동작 줄이기를 확인하고 초점·누름 효과를 보존한다.

### 05 새로고침 시 배경 등장 (AC-13)

- LandingBroadcast의 connecting 및 Track의 loading 안내는 화면 읽기 도구에만 전달한다. 초기 슬롯 공간을 유지한다. scene.ts에서 모델 로딩과 renderer.render 이후 호출하는 onFrame을 기준으로 준비를 판정한다. 중계 수신이나 타이머만으로 화면을 노출하지 않는다.
- 홈 장면 레이어에만 약 600ms의 불투명도 전환을 적용한다. 기존 필터와 전경을 유지하고 OS·수동 동작 줄이기를 존중한다. 실제 미편성·취소와 오류 안내는 유지한다. 디자인 시스템의 홈 전환 규칙을 갱신한다.

## 파일 구조

- src/features/arena-playback/controller.ts, sync.ts, playback.ts 및 같은 슬라이스의 홈 배경 컴포넌트와 스타일에서 관전 로직과 그래픽을 연결한다. scene.ts 변경은 기존 장면 재사용에 필요한 부분에 한정한다.
- src/app/page.tsx와 홈 스타일, src/features/sign-in/auth-entry.tsx에서 공개 화면과 인증 진입점을 조합한다. shared에는 홈 도메인 의존성을 추가하지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 기존 구제 지급과 응원 효과를 홈에 확장하지 않고 연결과 재생을 재사용하는 경계를 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 홈의 실제 표시와 장애 대체 동작, 관전 연결 집계와 구제 범위를 PRD와 중계 문서에 명시한다. 설치와 실행 진입점은 변하지 않고 README 변경은 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 홈 로고와 배경 배치, 작은 화면, 응원·장식 제외 규칙 |
| security-privacy | UPDATE | docs:prd/authentication-overview.md | 홈 로그인 진입과 실패 복귀, 공개 입장과 계정 동작 구분 |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 공개 중계와 실제 단계, 관전·참여 인원, 인증 복귀, 로그인 없는 입장.
- **전제조건**: 기존 경기 실행기와 저장소, 단일 Node 중계 서버. 미편성·장애에도 홈을 열 수 있다.
- **성공 후 보장**: 활성 화면마다 SSE 하나, 같은 경주의 같은 시간, 홈에서 계정과 경기 상태 변경 없음.
- **중요한 실패 후 보장**: 인증·3D·연결 장애를 구분하고 오래된 LIVE와 지표를 지우며 입장 경로를 보존한다.
- **의도적으로 지원하지 않는 사례**: 홈에서 베팅·응원·출석·구제, 자유 카메라 조작과 별도 경주 시뮬레이션.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| ---- | ---- | ---- | ---- | ---- |
| AC-2·3·4·7 | ADD | 통합 | 중복 구독, 역전 응답, 효과 누출 | tests/race-landing.test.ts에서 가짜 EventSource와 고정 시각으로 42→43 뒤 42 무시, 숨김·복귀·해제 시 활성 1→0→1→0, 단절 시 지표 제거, 복귀 후 최신 수치 수신과 이전 연결의 지연 이벤트 무시, 응원 후 변화 없음 |
| AC-5 | UPDATE | DB 통합 | 홈에서 구제 지급 | tests/betting-db.test.ts의 관전 검사에 같은 로그인·접수 가능 경기에서 홈 출처 미지급과 경기장 1P 한 번 지급을 대조한다. |
| AC-1~7 | NONE | 수동 브라우저 | 실제 DOM 겹침, WebGL·인증·전환 오류 | 아래 별도 브라우저 절차에서 실제 HTTP·화면·원장으로 확인한다. |
| AC-13 | NONE | 수동 브라우저 | 임시 안내 노출·빈 프레임·전경 이동 | 새로고침과 지연 응답에서 첫 렌더 전후 불투명도, 전경 좌표와 안내를 검사한다. |
| AC-11·12 | NONE | 수동 브라우저 | 메뉴 겹침·반복 연출 | 양방향 이동, 순서, 동작 줄이기, 중계 갱신과 초점을 확인한다. |
| AC-8~10 | NONE | 수동 브라우저 | 스타일 분기, 홈의 계정 조회·음향 회귀 | 양 화면 헤더 치수와 기존 로고 대비 확대, CTA 위치·필터·연결 수를 실제 브라우저에서 비교한다. |

### 의도적으로 제외하는 테스트

- 영구 스크린숏 비교와 외부 Google 실제 계정 접속은 추가하지 않는다. 테스트 세션과 실패 복귀를 사용하고 실제 OAuth 완료 여부와 구분한다. 기존 물리와 산식 단위 검사를 복제하지 않는다.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 별도 포트와 격리 PostgreSQL 17, 실제 환경변수를 제외한 사본에서 실행한다. 01은 pnpm test:race, pnpm test:betting:db로 위 두 파일의 경계를 검증한다. 02는 pnpm test:auth, pnpm test:race, pnpm build와 브라우저 확인을 수행한다.
- **태스크 완료 전**: 매 작업 pnpm lint, pnpm typecheck, git diff --check, npx lee-spec-kit docs-audit --json --enforce와 해당 범위 검사를 기록한다. 01에서 경기장 연결·재연결 및 응원 기존 검사도 유지한다.
- **Feature 완료 전**: 등록된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 전체와 별도 pnpm test:betting:db를 수행한다.
- **수동/UI 검증**: 02의 프로덕션 빌드에서 다음 절차를 수행해 실제 화면과 수신·저장 결과를 decisions.md에 남긴다.
  1. 1440×900, 390×844, 320×640에서 최초 화면과 세 단계 설명, 장식 부재, 실제 수박·캔 출전, 키보드·터치 입장과 뒤로가기를 확인한다. 시안과 캡처를 대조한다. 데스크톱과 모바일 각각 접수·준비·경주·결과·취소·미편성·장애 7개 상태에서 장식이 없어야 한다.
  2. 홈 단독→같은 서버의 경기장 추가→홈 숨김·복귀→전환으로 연결 수 1→2→1→2와 중복 해제를 확인한다. 같은 계정의 추가 베팅에도 한 명만 증가한다. 두 계정이 같은 레이서와 문구로 응원하고 세 번째가 다른 레이서를 응원할 때 경기장에 ×2와 별도 말풍선이 떠야 한다. 홈은 말풍선·콤보·환호음 0건이며 시계·버튼과 인원에 영향이 없어야 한다.
  3. 같은 라운드의 단계와 실제 중간 입장·복귀 프레임을 비교한다. 통제한 중계 표본에서 경주 61초에 물리 3780틱, 탈락 순서, 서버 확정 전 우승 미표시와 확정 뒤 결과를 확인한다. 미편성·취소·단절·재연결과 WebGL 차단·모델 오류를 각각 재현하고 상태 안내와 이동을 확인한다. 단절 시 LIVE와 두 지표가 사라지고 복구 시 최신 지표가 보이며 이전 연결에서 뒤늦게 온 값이 새 값을 덮지 않아야 한다.
  4. 인증 설정 없이 공개 입장, 실패 쿼리의 모달과 재시도, 유효 세션 로그아웃 및 실패 재시도를 확인한다. 0P 미정산 없음 계정이 홈에서 새 접수 단계에 진입해도 DB 잔액·원장이 그대로이고 베팅·응원·출석 요청이 0건인지 확인한다.
- **03 검증**: 공통 검사 및 pnpm test:auth, pnpm test:race, pnpm build를 실행한다. 별도 포트와 PG17에서 1440×900·390×844·320×640의 홈과 경기장을 캡처하고 헤더·정보 위치·로고 확대·단계별 필터·가독성·화면 넘침을 확인한다. 설정의 동작 줄이기·음량, 계정 로그인 실패와 로그아웃·뒤로가기, 홈 개인 요청·자동 소리·응원 없음, 기존 경기장 설정·계정·베팅·응원과 중계 유지도 확인한다. 기존 검증 스크립트를 임시 사본에서 활용하고 영구 테스트 파일은 추가하지 않는다.
- **04 검증**: 공통 검사, pnpm test:race, pnpm build 및 격리 브라우저에서 1440·390·320px 양방향 링크와 헤더 배치, 초기/중간/최종 위치·불투명도, 애니메이션 중 키보드 입장, 설정 및 OS 동작 줄이기, SSE 갱신·재연결 시 반복 여부를 검사한다.
- **05 검증**: 공통 검사, pnpm test:race, pnpm build 및 격리 브라우저에서 1440·390·320px 새로고침, 연결·GLB 지연, 첫 렌더 전·중·후 배경, 전경 이동·반복 없음, 입장, 보조기기 상태, 수동·OS 동작 줄이기와 오류·대기 안내를 확인한다.
- **전체 테스트 필요 여부**: Yes — 홈과 경기장이 중계와 인증을 공유한다.

## 관련 문서

- [Spec](./spec.md) · [Decisions](./decisions.md) · [Tasks](./tasks.md)
