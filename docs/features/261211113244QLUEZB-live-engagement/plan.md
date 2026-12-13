# Implementation Plan: live-engagement

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113244QLUEZB
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113244QLUEZB-live-engagement/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 거절 후 재시도, 지표 회귀와 시각 경계 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: a550bbd720056760679494111d59ea8ef14615c8a51fa088bfb8720c29af50d3
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 9ac1719624f7c4bf0dd33503c5cf087d87a28fc2c3782532830547881c1cd481
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 서버 | Next.js Node Route Handlers, Better Auth, PostgreSQL | 기존 로그인과 경기 기준시각, 베팅 기록을 재사용한다. |
| 전송 | 기존 단일 EventSource와 서버 공유 피드 | 구독 수를 보존하고 경기 데이터와 이벤트를 분리한다. |
| 화면 | React, 기존 픽셀 UI와 오디오 설정 | 재생 캔버스와 독립적으로 표시한다. |

## 아키텍처

### 01 관전·베팅 지표 (AC-1·2·7)

- current.server.ts의 최신 경기 조회와 같은 스냅샷에서 해당 경기 bets의 고유 계정 수만 집계한다. 경기 없음은 0으로 두고 새 경기 키에서 이전 수치를 버린다.
- events GET의 활성 구독만 센다. HEAD와 current 조회는 제외하고 abort·cancel·오류·느린 연결 종료 시 딱 한 번 감소시킨다. 최초 연결과 변경 시 기존 공유 폴링에서 metrics(경기 키, 관전 수, 참여 수)를 보낸다. 초기 race와 동시 전송은 한 청크로 묶거나 제한된 큐로 처리해 정상 연결이 끊기지 않게 한다.
- controller는 같은 연결에서 지표만 별도로 갱신한다. 숨김·오류·단절 시 지표를 지우고 재연결 때 최신 값만 받는다. 양쪽 화면 HUD에 관전·베팅을 함께 표시한다. race·pool의 시계 보정, 구제 요청과 개인 조회 경로를 호출하지 않는다.

### 02 응원 접수와 중계 (AC-3~5·7)

- POST /api/races/cheers는 기존 동일 출처·세션·계정 범위 검사를 재사용한다. 경기와 출전 식별자, 네 문구의 코드만 허용한다. 로그인 만료 401, 출처·권한 거절 403, 형식 오류 400, 경기·대상 불일치 409, 제한 429와 남은 밀리초, 조회 장애 503을 구분한다. 거절 시 전파·쿨타임 소비·원장 변경이 없다.
- 인증 후 최신 경기와 DB 기준 시각을 읽고 처리 경과를 반영해 접수 직전에 RACING 및 시작 이상 종료 미만, 출전 여부와 생존을 확인한다. shared/replay/timing.ts의 simulationTickAtViewingTime으로 60초 이후 3배속을 적용한다. 탈락 tick부터 낙하 연출 중에도 차단한다.
- 단일 프로세스에서 마지막 검사부터 계정별 3000ms 예약, 콤보 계산, 중계까지 await 없이 처리한다. 단조 시계로 만료를 판단하고 오래된 계정과 조합을 정리한다. 경기·레이서·문구가 일치하고 마지막 수락 후 2500ms 미만이면 누적한다. 이후 1부터 시작한다.
- 공개 cheer는 경기·레이서·문구 코드, 콤보, 순서와 시각만 포함한다. POST 성공은 접수만 알리고 발신자도 SSE로만 표시한다. 이력 재송신은 없다. 단절된 수신자가 다른 수신을 막지 않게 한다.

### 03 조작부와 연출 (AC-3~9)

- 데스크톱 하단과 모바일 응원 탭에 독립적인 생존 대상 선택과 ‘이겨라!!’, ‘떨어지지 마!!’, ‘다 밀어버려!’, ‘내 전재산 걸었다’ 버튼을 둔다. 비로그인은 로그인 창으로 안내한다. 전송 중 중복 클릭, 수락·429 이후 잔여 시간, 탈락 시 선택 해제와 재선택 안내, 실패 재시도를 지원한다.
- 경기 장면 위 탭 공통 레이어에서 만료·중복·이전 경기 이벤트를 버린다. 수신 순서로 동률을 구분하고 같은 조합은 위치를 유지한다. 빈자리 우선, 가득 차면 가장 오래 갱신되지 않은 자리만 바꾼다. 절대 만료 시각을 재검사해 이전 타이머가 새 항목을 지우지 못하게 한다. 화면 축소 시 최근 3개만 남기고 데스크톱에서는 최대 4개다. 중앙·HUD·조작부를 비우고 포인터를 통과시킨다.
- 기존 효과 타임라인과 별도로 시안의 두 MP3를 public/pixel/audio에 복사한다. 첫 수신 후 150ms 동안 모아 단독 또는 동시 환호를 한 번 재생하고 재생 중 새 소리는 건너뛴다. 사용자 조작 전 재생 제한과 파일 실패는 시각 표시를 막지 않는다. 설정의 음량·즉시 음소거를 따르고 동작 줄이기에서는 말풍선을 정지한다. 경기 변경·숨김·단절·해제 시 대기 작업과 소리를 정리한다.

### 04 내 베팅 기본 선택과 강조 (AC-10·11)

- arena.tsx가 계정과 경기 ID로 검증해 Roster에 넘긴 bet을 CheerControls에 전달한다. 현재 경기의 실제 접수 대상만 사용한다. 카드 임시 선택과 카메라 추적 대상은 독립적으로 둔다. 공개 이벤트나 서버 요청 형식은 그대로 유지한다.
- 경기와 계정 범위별로 초기 상태, 직접 고른 대상, 탈락 후 재선택 대기를 구분한다. 경주 중 초기 상태에서 생존한 본인 베팅이 확인되면 기본값으로 쓴다. 늦은 조회·탭 전환·추가 접수보다 직접 선택을 우선한다. 탈락 직후에는 자동으로 다른 대상에 돌아가지 않는다. 계정 전환·새 경기에는 초기화한다.
- shared/ui/pixel/pixel-select.tsx와 pixel-ui.module.css에는 선택적 표시만 지원한다. 응원 선택창과 목록에서 본인 접수 대상에만 기존 노란색 강조와 ‘내 베팅’을 표시한다. 체크·키보드 초점·비활성 표시는 구분하고 다른 선택창은 유지한다. 응원 조작부의 좁은 화면 배치와 접근 가능한 이름을 확인한다.

## 파일 구조

- src/features/race-lifecycle/{current.server,stream}.ts, src/app/api/races/events, src/features/arena-playback/{controller,arena}.tsx 또는 기존 .ts 모듈에 집계와 표시를 연결한다.
- src/app/api/races/cheers/route.ts와 race-lifecycle의 응원 모듈이 인증과 중계를 맡는다. 공용 코드와 전송 타입은 src/shared에 둔다.
- src/features/arena-playback의 roster, 조작부, 표시 상태와 스타일, src/shared/ui/pixel의 효과음 처리, public/pixel/audio를 연결한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 서로 다른 경로 번들의 상태 공유와 배포 제약을 평가한다. 현재 단일 Node 환경에서 globalThis로 중계와 제한 상태를 공유한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 참여 기준과 응원 동작을 확정하고 경기 운영 문서에 이벤트, 제한, 재연결과 프로세스 경계를 기록한다. 설치·실행 진입점은 변하지 않는다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 경기장 응원 위치, 조작, 설정과 시안 전용 연출의 차이를 기록한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~9의 실시간 지표와 공개 콤보, 인증된 응원, 반응형 조작과 환호음.
- **전제조건**: 단일 Node 서버, 연결된 경기 피드, 접수 시 유효한 로그인과 진행 중인 경기.
- **성공 후 보장**: 같은 중계를 보는 모든 화면이 같은 집계와 콤보를 받으며 응원이 경기 결과에 영향을 주지 않는다.
- **중요한 실패 후 보장**: 거절 이벤트와 신원은 공개되지 않고 재접속 시 오래된 연출을 반복하지 않는다.
- **의도적으로 지원하지 않는 사례**: 다중 서버 간 중계, 응원 영구 저장, 자유 채팅.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| ---- | ---- | ---- | ---- | ---- |
| AC-1·2·7 | ADD | 단위·통합 | 중복 연결 집계, 시계와 구제 재실행 | 두 연결 2→1→2, 조회·HEAD·베팅 재전송 시 변화 없음, 다음 경기 0 |
| AC-2·3·4·7 | UPDATE | DB 통합 | 추가 베팅 중복, 거절 시 쓰기 | 격리 DB에서 A 추가 접수 뒤 1, B 접수 뒤 2, 거절 전후 동일 원장 |
| AC-3~5 | ADD | 단위·통합 | 동시 요청 허용, 탈락 지연, 만료 오차 | 같은 계정 동시 1건, 2999ms 거절·3000ms 성공, 서로 다른 계정으로 60999ms 허용·61000ms에 3780tick 탈락 거절, 생존자도 종료 1ms 전 허용·종료 시각 거절, 2499ms 누적·2500ms 초기화 |
| AC-5·6·8·9 | ADD | 단위 | 교체 타이머 오작동과 환호 중첩 | A 갱신 후 두 크기 모두 B만 교체, 소리 1회, 음소거 즉시 정지 |
| AC-10·11 | UPDATE | 단위 | 늦은 응답과 탈락 후 자동 재선택 | tests/race-cheer-display.test.ts에서 접수 전 없음, 수박 기본값, 직접 고른 러버덕 유지, 탈락 후 비움, 계정·경기 변경 초기화 |
| AC-1~9 | NONE | 비테스트 | 실제 번들 분리와 화면 가림 | 아래 수동 관전·전송 확인으로 보완 |

02의 접수 단위 검사에서 정상 세션으로 입력 오류·대상 오류와 조회 실패(503)를 각각 유도한다. 각 거절 직후 같은 계정으로 유효한 요청을 보내 즉시 성공하고 성공한 건만 한 번 전파되는지 확인한다. 429가 기존 만료를 연장하지 않는지도 검사한다.

### 의도적으로 제외하는 테스트

- 실제 Google 인증, 외부 음원 생성, 픽셀 단위 스냅샷과 영구 브라우저 스크립트는 추가하지 않는다. 신규 단위·피드 검사는 tests/race-*.test.ts, DB 검사는 tests/betting-db.test.ts 확장으로 한정한다.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 01 피드·집계, 02 접수·중계, 03 표시·음향에 각각 pnpm test:race를 실행한다. 01·02는 격리 PostgreSQL에서 pnpm test:betting:db를 실행한다.
- **태스크 완료 전**: 매 작업 pnpm lint, pnpm typecheck, git diff --check, npx lee-spec-kit docs-audit --json --enforce 및 해당 수동 확인을 수행한다. 03은 pnpm exec tsx --test tests/pixel-effects.test.ts와 pnpm build도 실행한다.
- **Feature 완료 전**: 등록된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 전체를 수행한다. 별도 격리 DB에서 pnpm test:wallet:db와 pnpm test:betting:db를 확인한다.
- **수동/UI 검증**: 로컬 격리 DB와 세션 fixture, 별도 포트의 프로덕션 빌드를 사용한다. 01은 두 GET 연결·HEAD·취소·재연결과 숨김 탭 연결 종료와 단절 즉시 HUD 수치 숨김·복귀 시 최신 값, 추가 베팅·재전송·거절·새 경기에서 공개 필드와 HUD를 확인한다. 02는 두 구독에 익명·타 출처·위조 대상·잘못된 문구·경기 단계별 거절이 전파되지 않는지 보고 동일 계정 병렬 POST와 다섯 계정의 동일 응원으로 양쪽 ×5, 재접속 무재생을 확인한다. 03은 데스크톱과 모바일에서 AC-8 순서, 혼합 문구, 탭 전환과 탈락 후 재선택, 키보드·터치, 로그인 창, 동작 줄이기, 단독·동시 소리와 재생 중 음소거를 점검한다. 전후 카메라·시계·잔액·선택·구제 호출 수와 탈락·우승 연출을 비교하고 결과를 decisions.md에 기록한다.
- **04 검증**: pnpm test:race와 공통 검사, pnpm build를 수행한다. 3442에서 사용자가 테스트 중이므로 임시 사본의 격리 PG와 별도 포트를 쓴다. 데스크톱·작은 모바일에서 본인 접수 후 새로고침·중간 입장, 무베팅·비로그인, 늦은 조회와 직접 변경·탭 전환, 탈락, 계정·경기 전환을 점검한다. 목록·선택창의 문구와 선택 체크, 터치·키보드, 카메라 유지, 문구 클릭 전 POST 0건과 접수 내역 불변을 확인한다. PRD와 디자인 시스템의 표시 규칙을 동기화한다.
- **전체 테스트 필요 여부**: Yes — 공개 연결과 인증, 베팅·지갑·재생이 경기장을 공유한다.

## 관련 문서

- [Spec](./spec.md) · [Decisions](./decisions.md) · [Tasks](./tasks.md)
