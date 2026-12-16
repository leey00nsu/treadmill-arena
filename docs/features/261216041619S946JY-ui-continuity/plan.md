# Implementation Plan: ui-continuity

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261216041619S946JY
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-16
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261216041619S946JY-ui-continuity/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 추가 태스크 검증 기준 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 4ef56be26b238b79aec5374eea6a7dd6b30dca57c21b29fc9c821aecfbd4d35d
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: bc8edd1d5b711a82b15133a9dd8d9f913236efc0f5b444230ee4b20baf650431
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

Next.js App Router, React, TypeScript, CSS Modules와 기존 Pixel UI, Web Audio를 유지한다. 새 런타임 패키지와 API, 데이터 변경은 없다.

## 아키텍처

1. AC-1. 루트 layout의 AchievementNotifications 아래에 공개 화면 클라이언트 셸을 유지한다. pathname으로 홈·경기장·레이서·상점·랭킹·프로필·업적만 구분하고 관리자·인증 콜백·개발 경로는 제외한다. 공통 ArenaHeader, 로고, 내비게이션과 설정은 경로 key 없이 유지한다. 각 화면의 계정 버튼은 고정 폭 슬롯에 portal로 연결하고 기존 서버 세션 판정과 경기장 book을 유지한다. 전환 중에는 이전 개인 정보를 즉시 숨기고 페이지 해제 때 슬롯도 해제한다. 활성 링크·제목·초점·좁은 화면의 헤더 치수를 맞춘다. 계정 변경, 복원, 배포 교체에 필요한 재검증은 보존하고 중복 refresh만 제거한다. 중계와 3D 자원은 화면에서 소유한다.
2. AC-2. 셸의 단일 피드백 제공자가 기존 저장값과 동작 줄이기를 복원하고 업적 알림에도 같은 출력을 제공한다. 사용자 최초 입력에서 오디오를 활성화하고 클릭음만 우선 준비한다. 디코딩을 기다리는 첫 유효 조작은 한 번만 전달하며 숨김·무음·실패 시 폐기한다. 포털 포함 신뢰된 활성화 click을 한 경로에서 처리하고 키보드에서 click을 만들지 않는 탭·선택은 값 확정 시 처리한다. 기존 전용음은 공통음 대상에서 제외한다. 설정과 소리 소유권을 분리해 경기장 이탈 시 모터·음악·관중·아나운서와 예약을 정리하고 이동 클릭은 잘리지 않게 한다. 비경기장에서는 중계 클립을 선로딩하지 않는다. 디자인 예시는 독립 유지한다.
3. AC-3. shop의 광고 상태와 탭 줄, 광고 컴포넌트와 전용 요청 경로를 없앤다. 경기장의 신청·검토·취소·지갑 갱신, 상점 구매와 업적 표시는 보존한다.
4. AC-4~5. 문서와 포털 포함 overflow 목록을 실제 scrollHeight/Width와 대조해 공통 픽셀 스타일을 적용한다. OS 자동 숨김은 유지한다. 로그인 Dialog의 초점·취소·에러·콜백 계약을 보존하며 포털에 테마와 PixelButton을 적용한다.
5. AC-6. ArenaPanels에서 첫 프레임 유무와 무관하게 같은 grid 행·열과 모바일 높이를 예약한다. 중계 안에서만 준비 문구를 쓰고 우측과 하단은 정적 제목과 aria-busy, 스피너를 표시한다. 미확인 행동을 비활성화한다. 첫 표시 가능한 프레임에서만 opacity 전환하고 모션 축소 시 즉시 보인다. 서버 지연과 WebGL 실패를 구분해 기존 재시도 경로와 마지막 정상 장면을 유지한다.
6. AC-7~8. 관중·라벨·응원, 경기 결과, 조작 팝업, 모달의 부모 stacking context와 top layer를 조사한다. 경기 화면 내부 순서를 명시하고 장식은 pointer-events를 통과시킨다. 현재 트랙 preset별 설명은 실제 물리 설정과 대조한 정적 문구로 두고 아이콘 버튼과 설명을 연결한다. 경계에서 위치를 보정하고 터치 토글·초점 이탈·Escape·트랙 교체 시 정리한다.

7. AC-9~10. 확인된 비로그인만 전용 아바타 키를 전송한다. 기존 로그인 기본값 default, 연결 확인 전 제외, 좌석 순서와 계정 합산, 비공개 정보 보호를 유지한다. 관중 표시 전용으로만 픽셀 실루엣을 만들고 WebGL과 DOM에서 동일하게 사용한다. 알파 테스트로 사라지거나 불투명해지지 않게 합성하며 기존 아바타의 투명도와 렌더 순서를 보존한다. 홈의 자기 좌석 조작만 없앤다.
8. AC-7·8·11. 승리와 KO 등 연출에서만 사각 배경과 사각 그림자를 제거한다. 글자 자체의 외곽선과 픽셀 그림자, 필요시 겹친 응원 위치 조정으로 가독성을 확보한다. 트로피와 문구의 flex 중앙 정렬을 깨는 아래 여백을 정리한다. 기존 아이콘 배포·라이선스 방식으로 지정 SVG를 사용한다.
9. AC-12. 공통 컴포넌트부터 페이지별 폰트·line-height·패딩·아이콘·타이포그래피를 점검한다. 다중 행·표·본문의 좌우 의도와 기준선을 보존하며 3D와 캔버스 문구는 시각 검증한다. 원인이 확인된 영역만 교정한다.
10. AC-13~14. 기존 STANDARD의 beltMap과 조명 갱신 경로를 그대로 보존한다. 다른 네 프리셋은 생성 시에만 결정적 반복 텍스처와 레일 색을 선택한다. 카메라와 형상, 게임 물리, 램프와 벨트 이동 시계는 유지한다. 교체 시 이전 텍스처와 재질을 해제하며 홈과 경기장에 같은 장면을 쓴다.

## 파일 구조

- 01: src/app/layout.tsx, src/app/ 공개 경로와 셸, src/features/arena-playback/arena-header.tsx 및 arena.module.css, 각 화면의 ArenaHeader 호출부, sign-in/auth-entry.tsx와 계정 슬롯.
- 02: src/shared/ui/pixel/{use-pixel-effects,effect-audio}.ts 및 제공자, src/features/arena-playback/{arena,arena-settings,roster}.tsx, 기존 효과음 호출부, tests/pixel-effects.test.ts.
- 03: src/features/collection/shop.tsx 및 shop.module.css, src/features/live-marquee/marquee-shop.tsx.
- 04: src/app/globals.css, src/shared/ui/pixel/pixel-ui.module.css, src/features/sign-in 및 스크롤 누락 패널과 Dialog.
- 05: src/features/arena-playback/{arena,roster}.tsx, arena.module.css, 첫 프레임 표시부와 로딩 상태.
- 06: src/features/arena-playback/의 HUD·관중·응원 및 트랙 도움말, src/shared/ui/pixel/pixel-effects.module.css, 아래 두 공용 문서.

- 07: src/features/race-lifecycle/audience.ts, src/shared/audience.ts, arena-playback의 spectators, audience-layer, seating, landing-broadcast와 외형 표시부, tests/race-stream.test.ts 및 tests/race-audience.test.ts.
- 08: src/shared/ui/pixel 및 public/pixel/pixelarticons, arena-playback의 all-out, track-help 및 연출 CSS.
- 09: src/app, src/features, src/shared/ui의 실제 정렬 오류가 확인된 텍스트와 스타일, 캔버스 문구.
- 10: src/features/arena-playback/stadium.ts와 필요시 인접 벨트 텍스처 모듈. 각 태스크에서 PRD와 디자인 시스템의 해당 규칙을 동기화한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 공통 UI와 화면별 세션·중계 자원의 수명 분리가 핵심이다. [D001](decisions.md)에 기록한다. 표시 전용 익명 구분과 트랙 재질의 경계는 D002에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 홈 설정 전용 클릭음과 상점 광고 등 기존 규칙을 교체한다. 서버 구조·배포·시작 절차는 유지한다. 구현 검수에서 발견한 인증 조회 실패 처리와 비로그인 관중 설명도 해당 공용 문서에 반영한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:designs/design-system.md, docs:prd/authentication-overview.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 공유 설정, 로그인, 스크롤, 고정 레이아웃과 도움말, 익명 관중, 정렬, 경기 연출, 트랙 재질 |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: US-1 AC-1~14, 데스크톱과 터치에서 동일한 조작 결과.
- **전제조건**: 격리 로컬 DB와 테스트 계정, 게스트, 전환 가능한 경기 및 모의 지연, 브라우저 재생 허용.
- **성공 후 보장**: 헤더 유지, 조작당 1회 효과음, 중계 자원 해제, 결과 가독성, 주문 보존.
- **중요한 실패 후 보장**: 음원 실패가 이동을 막지 않고 인증 실패·연결 단절에 과거 계정 표시나 거래 재전송이 없다.
- **의도적으로 지원하지 않는 사례**: 외부 OAuth 페이지 스타일, 강제 OS 스크롤바 변경, 브라우저 자동재생 제한 우회.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| ---- | ---- | ---- | ---- | ---- |
| AC-1 | NONE | 비테스트 | 헤더 재생성·세션 잔류 | 실제 DOM 동일성, 문서 요청과 백엔드 세션 |
| AC-2 | UPDATE | 단위 | 설정 무시·첫 음 누락·이중 재생 | tests/pixel-effects.test.ts의 모의 소스 시작 건수와 음원 요청 |
| AC-3~5 | NONE | 비테스트 | 광고 중복·스크롤 누락·로그인 실패 후 초점 유실 | 실제 주문·요청과 화면 키보드 이동 |
| AC-6~8 | NONE | 비테스트 | 위치 이동·결과 가림·설명 잘림 | 화면 좌표·겹침 캡처와 트랙 계약 |
| AC-9~10 | UPDATE | 단위·통합 | 게스트 헬멧 오인·세션 전환 오류 | race-stream과 race-audience의 실제 SSE 결과, 기본 계정과 비교 |
| AC-11~12 | NONE | 비테스트 | 사각 배경 잔류·글자 정렬 | 실제 브라우저 텍스트/아이콘 좌표와 캡처 |
| AC-13~14 | NONE | 비테스트 | 재질 혼동·기본 변경·전환 누수 | 동일 편성 전후 캡처와 원본 물리 코드 비교 |

### 의도적으로 제외하는 테스트

기존 자동 검사와 아래 브라우저 확인을 병행한다. 영구 E2E 인프라 추가, CSS 문자열 단언, Google 실계정 로그인 및 외부 유료 검토는 제외한다.

### 검증 실행

- **구현 중**: 각 작업에서 pnpm typecheck와 아래 번호별 검사를 수행한다. 격리 환경에서 실행하며 원격 쓰기와 실제 결제는 없다.
- **태스크 완료 전**: pnpm lint, git diff --check 및 각 번호의 결과와 미검증 조건을 tasks.md에 기록한다.
- **Feature 완료 전**: 설정된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 전체. 개별 tsx 실행은 태스크 검증이다.
- **수동/UI 검증**: 로컬 Chrome 데스크톱 1440×900과 터치 390×844, 좁은 320px 및 확대 확인. 아래 순서대로 확인한다.
- **전체 테스트 필요 여부**: Yes — 공용 셸과 세션, 경기장 상호작용 영향.

1. 게스트와 테스트 세션으로 메뉴 순회·뒤로/앞으로, 동일 document와 banner 확인. 다른 탭 로그아웃 후 이전 닉네임·잔액 미노출, 홈↔경기장 왕복 후 SSE 연결 하나, 다른 화면에서는 관전 연결 해제 확인. pnpm test:auth.
2. pnpm exec tsx --test tests/pixel-effects.test.ts tests/race-arena-audio.test.ts tests/race-audio-mixer.test.ts. 최초 진입 전 저장값 설정, 지연 디코딩·실패, mute/0, 설정 전환, 일반 클릭과 전용음 및 포털·Enter·Space에서 소스 시작 1/0건과 이탈 후 중계 정지 확인.
3. pnpm exec tsx --test tests/collection.test.ts tests/marquee-shop.test.ts. 상점에 광고 요청과 탭 없음, 상품 구매·보관함, 경기장 모의 승인과 대기 주문 취소·30P 환급 1회 확인.
4. pnpm test:auth. 로그인·에러 복귀·재시도·Esc와 초점 복원 확인. 계정·확성기·상점·안내·기타 긴 목록 및 문서와 포털의 스크롤 스타일과 터치 도달 확인.
5. pnpm exec tsx --test tests/race-arena-transition.test.ts tests/race-arena-sync.test.ts. 첫 중계 응답 2초 지연, 오류 후 재연결, 모션 축소와 다음 라운드 확인. 01 착수 전 895866e와 05 이후 및 최종본에서 같은 머신·Node·Chrome·로컬 프로덕션 빌드·고정 경기 응답을 사용한다. 뷰포트별 새 컨텍스트, 캐시 비움, 무워밍업, 동시 1명, 직접 진입·새로고침·홈 이동별 각 3회. 첫 틀부터 장면 표시 후 1초까지 매 프레임 헤더·중계·패널·하단의 DOMRect와 누락 기록. 표시되는 영역 경계의 최대 절대 이동과 중앙값·범위(px), 목표 0, 누락은 실패로 별도 보고한다. 거래 활성화 지연·불필요한 연결 여부도 확인한다. 환경·재현 명령과 스크립트·원본은 artifacts/performance/에 보존하고 D001 Performance Evidence와 비교 HTML에 실측 및 한계를 남긴다.
6. pnpm exec tsx --test tests/race-audience.test.ts tests/race-arena-events.test.ts. 본인 좌석과 응원을 결과 위치에 겹쳐 카운트다운·우승·무승부·전원탈락 화면을 캡처하고 모달과 메뉴 클릭·초점을 확인한다. 다섯 트랙 도움말 열기·닫기와 화면 경계, /dev/design 예시 영향, docs-audit --json --enforce 확인.

#### 실패와 복원 판정 기준

- 01: 서로 다른 닉네임과 잔액을 가진 격리 계정 A→B 변경, 이력 복원·pageshow, 배포 대기 후 공개 재개를 각각 재현한다. 별도 세션 조회로 현재 사용자와 로그아웃 여부를 확정한다. 변경 통지 또는 복원 직후부터 검증 응답을 지연한 구간과 완료까지 DOM 변경 기록과 프레임을 대조해 A 메뉴·잔액·개인 내역이 잠깐이라도 나타나거나 A로 조작 가능하면 실패다.
- 02: 재생 허용 상태에서 최초 포인터 입력과 click 없이 방향키로 탭을 변경하는 첫 입력을 별개 새 컨텍스트에서 확인한다. 오디오 소스 시작 기록을 입력별로 나눠 선택 확정은 1회, 비활성·호버·타이핑·스크롤·프로그램 변경은 각각 0회여야 한다. 무음·효과음 0에서도 같은 확인을 반복한다.
- 03·05: 격리 DB에서 광고 접수 완료 직후 브라우저에 반환할 응답만 차단한다. 단절과 재연결, 조회와 같은 요청 재시도에서 단일 주문과 원장 차감 30P 한 건을 확인한다. 대기 취소도 응답 유실과 중복 요청을 재현해 원장 환급 30P 한 건과 원래 잔액을 대조한다. 베팅 확정 직후에도 연결을 끊고 복원하여 주문과 차감이 각각 한 번이며 재연결 자체가 쓰기를 만들지 않는지 확인한다.
- 05: 응답 대기 시 미확인 값에 가짜 0이 없고 상태 안내가 접근성 트리에 노출되어야 한다. 포인터·키보드로 미검증 거래 요청이 발생하지 않아야 한다. 재연결 중 마지막 장면과 안내를 캡처하고 정상 다음 경기에서는 초기 안내가 DOM에 다시 붙지 않는지 확인한다.

7. pnpm exec tsx --test tests/race-stream.test.ts tests/race-audience.test.ts tests/race-landing.test.ts. 로컬 게스트·로그인 기본·장착 계정 동시 확인, 로그아웃·재접속·여러 탭·미확인, 자기·타인 3D/DOM 일치, 홈 버튼과 포커스 부재, 장착 거절과 카탈로그 미포함 확인.
8. pnpm exec tsx --test tests/pixel-effects.test.ts tests/race-arena-events.test.ts. 320·390·1440px 모의 우승 시 트로피와 문구 세로 중심 및 그룹 가로 오차 1 CSS px 이내. KO·다중 탈락·포인트·카운트다운·전원 탈락·무효·응원 겹침의 실제 화면과 사각 배경 부재 확인. 아이콘 원본 대조와 포인터·터치·키보드 재검사.
9. 같은 세 폭과 200% 확대에서 AC-12 전체 경로(격리 관리자 포함), 게스트와 로그인, 긴 값·빈 상태·오류·팝업·표·캔버스 글자를 화면별 기록. 중앙형 요소와 텍스트 행의 수평·수직 중심 오차, 잘림·침범과 글리프의 시각 중심을 구별한다. pnpm test:auth 및 공통 조작 확인.
10. pnpm exec tsx --test tests/race-arena-camera.test.ts tests/race-arena-transition.test.ts. 같은 고정 경기의 프리셋별 전환과 기본 복귀, 세 시점·홈·모바일·밝은 레이서, 저채도 구분 및 재질 자원 해제를 관찰한다. 변경 전 기본 캡처와 속도별 동작을 비교하고 git diff로 물리·치수·카메라 불변을 확인한다. 최종 확인은 기존 전체 검사와 강화한 layout.mjs 18회 및 DRAIN=1 REPS=1 6회, 문서 감사로 진행한다.

#### 추가 검수 판정 기준

- 07. 로그인 전후와 숨김 탭 복귀에서 게스트는 연결당 1석, 계정은 여러 탭 1석이며 공개 관전 수도 일치해야 한다. 익명 키로 구매·수집·장착을 각각 시도해 카탈로그와 보상·장비·원장에 변경이 없음을 확인한다.
- 08. 출발 GO와 무승부도 검정 박스가 없어야 한다. 일반 네임태그와 말풍선은 기존 외형과 위치를 유지하며 중요 문구와 겹치는 경우만 조정한다.
- 09. 단일 중앙형 제어는 내용 묶음과 가용 내부 영역 중심 차이 1 CSS px 이내, 아이콘과 문구 행의 세로 중심 차이도 1px 이내다. 좌우가 비대칭인 제어는 아이콘·화살표 예약 공간을 뺀 문구 칸으로 판단한다. 표는 같은 열의 의도된 시작 또는 끝선과 같은 행의 동일 서체 기준선 오차가 1px 이내여야 한다. 여러 줄은 문단 시작선과 줄 간격을 보존하고 잘림·불필요한 겹침이 없어야 한다. 예외인 의도적 광학 보정은 화면 근거를 남긴다.
- 10. 레일·가장자리는 급경사 주황 화살표, 고속 시안 이중선, 난투 적색 사선, 빙판 얼음빛 서리로 구분한다. 알려진 벨트 이동 거리 두 값으로 기존 2m 반복 방향과 위상 차이를 계산해 실제 UV 변화와 대조한다. 고정 리플레이 좌표와 순위, 원래 물리·카메라 코드 불변을 확인한다. 각 트랙에서 기본 복귀 시 동일 조건의 표면 픽셀과 조명, 원래 캔버스 유지, 렌더 지속과 이전 맵 해제를 확인한다.

## 관련 문서

- Spec: [spec.md](spec.md)
- Decisions: [decisions.md](decisions.md)
