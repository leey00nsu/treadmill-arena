# Implementation Plan: first-visit-onboarding

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261218061217YLK7X9
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-18
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261218061217YLK7X9-first-visit-onboarding/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 로그인 세션·경주 진행·실제 출력 관찰 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: d3ce9fd1f6850b3425273bd266cc9b188cb4c92cceb6a561335859dc677f11dd
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: c8cc00f4ed2cf0e76d270f09d32f0792cc121a78be4dd9a82c362cc2fc155f14
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 화면 | Next App Router, React, Radix Dialog, 기존 픽셀 UI와 CSS Modules | 헤더와 포커스 규칙 재사용 |
| 상태 | 공용 레이아웃 + 브라우저 저장소, 기존 PixelFeedback과 EffectAudio | 계정과 독립, DB·쿠키·새 오디오 엔진 불필요 |

## 아키텍처

1. PublicLayout에서 화면을 가리지 않는 기존 PublicShell 경로 판정을 유지한다. 최초 판정은 / 및 /arena에서만 수행한다. 서버 렌더와 첫 수화에 브라우저 정보를 읽지 않는다. 미판정 시 배경 입력·오디오를 차단하고 초기 렌더 직후 저장소를 읽는다. 중계와 헤더, 경기장 자식은 계속 마운트한다. 포털은 inert 대상 밖에 둔다. 다른 공개 페이지에서 진입할 때 이미 재생 중인 소리도 정지한다.
2. 첫 방문 완료 키는 버전이 있는 고정값 하나이며 계정 정보가 없다. 기존 음량만 있고 키가 없으면 미완료다. 잘못된 값·읽기 예외는 미완료로 처리한다. 완료는 버튼을 누를 때만 기록하고 같은 문서에서는 메모리에도 유지한다. 저장 차단 시 홈→경기장 SPA 전환까지 재질문하지 않는다. 재로드 시 저장 실패분은 다시 물을 수 있다. 재진입 시 완료를 다시 확인한다.
3. 홈의 로그인 실패 쿼리는 로그인 창 우선이다. 실제 AuthEntry 표시 및 닫힘과 연계하며 이미 로그인했거나 창이 없으면 안내가 막히지 않게 한다. 쿼리만으로 영구 우회하지 않는다. 필수 안내는 Esc·외부 클릭·포커스 이탈을 막고 배경 단축키·자동 팝업과 중첩을 피한다. 처음부터 켜기/끄기 미선택이며 소리 선택은 임시 값이다. 입장 제스처에서 명시적 전체 무음 값을 기존 엔진에 동기 반영하고 계정·보상·지갑·베팅 동작을 호출하지 않는다. 홈은 router.push('/arena'), 경기장은 그대로 닫는다. 빠른 중복 입력을 막는다.
4. 오디오 기본값 복원과 별도로 안내 시 일시 재생 금지를 둔다. 저장된 ON을 덮어쓰지 않고 캡처 단계의 activate/interact, 비동기 시작·믹서와 경주음까지 막는다. 입장 시 켜기라면 이전 값도 ON인 경우를 포함해 직접 사용자 입력 안에서 재생을 시도한다. 끄기는 완전 무음이다. 기존 네 채널 값, 실패 상태와 설정 재시도를 보존한다. 설정 일반의 다시 보기는 현 선택을 표시하고 취소할 수 있다. 확인하면 설정만 반영하고 기존 화면에 남는다.
5. 게임 내 한 화면으로 승인된 시안을 구현한다. 기존 제공 이미지·서체만 쓴다. 설정 공통 하단, 로그인 버튼 아래, 첫 안내에서 동일한 방침 본문을 연다. 중첩 모달은 최상단만 닫고 호출한 컨트롤로 초점을 돌린다. 좁은 화면은 본문 스크롤과 링크 줄바꿈을 허용한다. 수정 승인된 artifacts/change-report.html 본문을 기준으로 검토용 표시를 교체하고 시행 예정일 2026년 12월 18일, 운영자 코드오랑우탄, 복사 가능한 code.orangutan.business@gmail.com 메일 링크와 실제 처리 기준을 제공한다. 첫 방문과 다시 보기의 소리 그룹은 게임 소리로만 표시하며 필수 선택 동작은 유지한다. 방침 열람은 동의가 아니다.

## 파일 구조

- src/app/public-shell.tsx 및 필요 시 src/app/home.tsx, src/app/public-account.tsx — 경로·우선순위·입장
- src/shared/ui/pixel/ — 공통 모달·상태 및 스타일, use-pixel-effects.ts와 effect-audio.ts. shared에서 app/features를 참조하지 않는다.
- src/features/arena-playback/arena-settings.tsx와 CSS, src/features/sign-in/auth-entry.tsx와 CSS — 방침 및 안내 다시 보기
- tests/race-first-visit.test.ts, tests/race-audio-mixer.test.ts — 상태·오디오 경계
- docs/prd/treadmill-arena-prd.md, docs/prd/authentication-overview.md — 공개 경로 및 첫 방문 규칙

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 첫 입력 오디오와 브라우저 완료 상태가 인증 및 경주 라이프사이클에 영향을 주지 않도록 D001에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 사용자 초기 진입과 로그인 창의 열람 경로를 갱신한다. 개발자용 설치·온보딩 문서와 아키텍처, 운영 환경, 데이터 수집 계약은 유지한다. README 변경 없음.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~8, 첫 방문·설정 재열람·로그인 실패 우선순위·방침·선택별 오디오.
- **전제조건**: 포털과 저장소를 사용하는 실제 브라우저, 새 프로필과 기존 음량, 로그인 여부와 무관.
- **성공 후 보장**: 완료 시 두 화면에서 재표시하지 않고 채널별 음량을 보존한다. 방침만 열면 아무것도 완료되지 않는다.
- **중요한 실패 후 보장**: 저장 실패에도 입장 가능, 오디오 차단 시 재시도 가능, OAuth 실패 창을 닫은 후 미완료 안내 복귀.
- **의도적으로 지원하지 않는 사례**: 기기 간 완료 동기화, 새 인증·보상·약관 동의 흐름, 운영자 미확정 정보의 법적 확정.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·4·5 | ADD | 단위 | 저장 차단·잘못된 값·첫 방문 생략 | tests/race-first-visit.test.ts에서 가짜 저장소와 명시적 예상 경로·완료 값을 사용한다 |
| AC-4 | UPDATE | 단위 | 기존 ON 자동 재생·채널 초기화 | tests/race-audio-mixer.test.ts에 재생 차단과 선택 후 활성화 횟수·네 채널 값 비교를 추가한다 |
| AC-1~8 | NONE | 브라우저 수동 | 모달 중첩·클릭음·경로·표시 오류 | 별도 영구 E2E 의존성 없이 아래 Chrome 시나리오로 확인한다 |

### 의도적으로 제외하는 테스트

외부 Google 실제 인증과 전광판 외부 요청, 운영 DB 조작, 법률 검토를 대체하는 검사는 하지 않는다. UI는 게스트 및 격리된 PostgreSQL의 Better Auth 테스트 세션으로 재현한다.

### 검증 실행

- **구현 중**: pnpm exec tsx --test tests/race-first-visit.test.ts tests/race-audio-mixer.test.ts, pnpm typecheck
- **태스크 완료 전**: pnpm lint, pnpm build, pnpm test:auth, pnpm test:race, git diff --check, 아래 브라우저 검증
- **Feature 완료 전**: pnpm typecheck, pnpm test:props, pnpm test:wallet, pnpm test:betting, docs-audit --enforce와 앞 검사 전부
- **수동/UI 검증**: 로컬 Next에서 Chrome 새 컨텍스트로 /, /arena 직접 진입, /racers에서 이동, /?login=failed, /shop·/rankings 비대상 확인. 320·390·1440px에서 가로 넘침·스크롤·키보드·Esc·외부 클릭·중첩 방침 닫기·초점 복구를 검사한다. 미선택·선택 후 새로고침·완료 후 양 경로 재방문·저장소 읽기/쓰기 차단·다시 보기 취소·경기장 문서 유지 확인. 기존 unmuted 및 개별 음량으로 시작해 AudioContext 생성·resume과 채널 상태를 관찰하고 켜기/끄기 및 재생 실패·복구를 확인한다. 방침 세 진입점과 양쪽 설정 탭, 로그인 오류 유지, 추가 보호 동작·신규 중계 요청 부재를 확인한다.
- **인증 및 진행 검증**: 주 에이전트가 별도 PostgreSQL 17에 마이그레이션하고 테스트 계정과 Better Auth testUtils 쿠키를 만든다. 쿠키 외 저장소가 빈 상태에서 /, /arena, /?login=failed에 각각 진입해 인증된 헤더, 안내 1개, 실패 창이 없는 경우의 정상 완료를 확인한다. 게스트 실패 시에는 오류를 먼저 닫아야 안내가 보인다. 같은 조건의 완료 브라우저와 네트워크 로그를 비교하여 인증·세션 조회 및 중계 연결이 안내 때문에 늘지 않는지, 입장 전후 보호 동작 POST가 없는지 확인한다. 실제 루프나 고정 경기 SSE로 안내 뒤 카운트다운 또는 단계가 진행하고 /arena 닫기 후 같은 문서에서 최신 시점인지를 확인한다.
- **오디오 출력 검증**: 주 에이전트가 Chrome 초기 스크립트로 AudioDestination 직전 신호를 AnalyserNode로 관찰한다. 설정에서 재생을 시작해 비영 신호를 확인한 뒤 SPA로 첫 방문 대상에 진입한다. 안내 중·방침 열람·끄기 확정 후에는 모든 출력 연결의 신호가 0이거나 연결이 닫혀야 한다. 켜기 확정 후 비영 신호를 다시 확인한다. 컨텍스트 상태만으로 통과시키지 않는다.
- **문구와 접근성 검증**: AC-2의 관전·도감·상점·랭킹과 Google·직접 수령 10P·베팅·응원·야유·업적·아바타·칭호를 확인한다. AC-3의 플레이어 번호·건너뛰기 및 제거한 세부 문구가 첫 화면에 없고 세 방침 본문이 동일하며 AC-7 이메일 텍스트와 mailto 주소, 예정일, 보유 기간과 권리 안내를 대조하고 AC-8의 게임 소리 이름과 선택 조건을 확인한다. 실제 메일은 보내지 않는다. 동작 줄이기 적용 시 모달의 확대·이동이 사라지고 키보드로 조작 가능해야 한다.
- **전체 테스트 필요 여부**: Yes — 공용 레이아웃과 오디오 입력이 여러 페이지에 공유된다.

## 관련 문서

- Spec: [spec.md](spec.md)
- Decisions: [decisions.md](decisions.md)
