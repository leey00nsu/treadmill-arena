# Implementation Plan: arena-seat-view

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261217084613XQAY3X
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-17
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261217084613XQAY3X-arena-seat-view/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 이전 롤백·시야선과 상태 불변 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: f773628a5c521a385990fce434bb9f03c3e2fcfd8fc7951968c2d041946f89ac
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 9d30adad5759a35244f9455acec5d0cd7c6d22c25e4beedd1e84f17437e609f4
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

기존 Next.js·TypeScript·PostgreSQL·Drizzle·SSE와 Three.js, 픽셀 UI를 사용한다. 새 라이브러리나 물리 연산을 추가하지 않는다.

## 아키텍처

### 01 · 전광판 계약과 이전 (AC-1)

- 공통 상수 10,000ms와 30P를 송출·예상 대기·광고 신청·개발 도구·클라이언트 검증에 적용한다. 중단 시 경과 제외와 게임 시계, 광고가 없을 때 기본 문구, 동일 요청 재처리와 취소·업적 정책을 보존한다.
- 남은 시간만으로 구형과 신형을 구별할 수 없다. Drizzle 추가 마이그레이션으로 marquee_state에 기존 30초 기준을 식별하는 필드를 둔다. 구버전에서도 허용되는 추가 변경만 하고 기존 remaining_ms 제약은 보존한다. 새 코드가 기존 단일 행 잠금 안에서 새 기준을 명시한다. 혼합 버전이 동일 주문을 갱신하지 않도록 기존 실행기·웹 쓰기 종료 후 전환하며 롤백 시 새 송출이 남은 상태로 구 실행기를 재가동하지 않는다. 주문·원장·완료 이력 일괄 수정 금지.
- 첫 잠금에서 기존 활성분은 저장된 잔여에서 정상 경과를 한 번 빼고 20초를 차감한다. 0 이하는 지금 완료 처리하고 초과분은 넘기지 않는다. 일시 중단이면 다음 주문은 재개 후에 시작한다. 상태·기준·체크포인트·revision·완료 활동을 원자 반영한다. 웹 조회가 먼저 와도 전환을 저장하고 재조회·동시 틱에서 재차 감산하지 않는다. 정상 전환 뒤 게임 시각 장기 이동은 기존처럼 광고 여러 건을 순차 소진한다.
- 기존 브라우저가 가진 30초 스냅샷은 새 revision에서 대체한다. 재연결 때 동일 광고 효과음을 중복 재생하지 않는다. 기존 10회 완주 칭호는 시간을 하드코딩한 설명까지 동기화한다.

### 02 · 좌석 카메라와 전환 (AC-2)

- 배정된 selfKey와 getPlacement의 동일 키를 매칭하여 seating.ts의 고정 월드 좌표를 쓴다. 화면에 투영한 위치·흔들리는 아바타는 기준에서 제외한다. 추가 SSE·계정 정보·서버 쓰기는 없다. 로그인 전후, 만석, 다른 기기, 재접속 시 다른 키를 대신 선택하지 않는다.
- camera.ts의 원근 카메라를 기존 scene에서 전환한다. 좌우·깊이 고정, 트랙 중심 조준, 레이서와 트랙이 보이는 화면비별 시야각을 사용한다. 앞줄 점유와 난간이 시야선을 가릴 때만 높이를 최소 보정하고 오버레이나 레이서 움직임으로 높이가 떨리지 않게 한다. 앞뒤 열 및 좌우 극단, 좁은 트랙과 작은 화면에서 가림을 검증한다.
- 사용자가 고른 내 시점과 자동 우승 연출을 분리한다. arena.tsx의 라운드 교체 때 자동 정면 초기화보다 내 시점 선호를 우선한다. 우승 클로즈업은 임시이고 수동으로 다른 시점을 고르면 복귀 예약을 취소한다. 무효·취소는 우승 연출 없이 유지한다. 배정 확인 중에는 버튼 비활성 및 정면 대체, 복구 시 현재 자기 자리로 다시 연결한다. 페이지를 떠나면 선호를 저장하지 않는다.
- arena-stage에서 정면·탑뷰·내 시점·추적과 임시 우승 버튼을 작은 화면에서도 조작할 수 있게 한다. 내 시점에서 자기 아바타와 표식만 숨기고 자신의 응원을 포함한 화면 밖 말풍선은 기존 방향 안내를 적용한다. 이름표·관중·광고·응원 투영에 동일 카메라를 사용한다. 홈, 리플레이 시간과 승패, 다른 시점의 기본 동작은 변경하지 않는다.

- 03 · seating의 세 구역을 11×3, 6×3, 6×3으로 구성하고 stadium의 계단·조명·전광판과 정면 카메라를 함께 맞춘다. camera와 spectators는 같은 구역의 모든 앞열을 처리한다. 응원·광고·아바타 투영과 좌석 배정의 고정 수치를 확인한다. 홈의 공용 정면 구도도 반영한다.

- 04 · C 정면의 narrow 보간은 기존과 같다. 높이 4.2 + 0.1n, setback 5.35 + 2.65n, 하단 각은 atan2(height + rise + 0.98, setback - 0.22). 전광판 높이 2.85, y 9.61, z 11.6. 기존 pitch p, 세로 반화각 t 기준 shift s = −0.24 rad, lo = tan(t−s), hi = tan(t+s), 회전 x = −p−s, 세로 화각 2atan((lo+hi)/2), 투영행렬 요소 9 = (hi−lo)/(hi+lo). 역행렬 갱신과 낙하·화면비·전환 시 잘림 검사를 포함한다.

## 파일 구조

- 01 · src/shared/{marquee.ts,db/schema.ts}, drizzle/ 및 meta, src/entities/marquee/, src/features/{arena-playback/marquee-board.ts,live-marquee,local-dev-tools}, 관련 업적과 테스트.
- 02 · src/features/arena-playback/의 arena, arena-stage, camera, scene, seating, spectators, audience-layer, cheers, 시점 스타일과 해당 테스트. 공용 문서는 각 작업의 Docs 경로로 제한한다.

- 03 · src/features/arena-playback/의 관중석·경기장·카메라와 관련 투영, tests/race-arena-camera.test.ts, tests/race-audience.test.ts 등 기존 좌석 관련 검사, PRD와 실행 개요.

- 04 · src/features/arena-playback/의 camera·seating·stadium과 관련 투영, 기존 카메라·정면 관련 테스트 및 실행 개요.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 기존 결제 주문의 시간 이전과 내 좌석의 소유·연출 경계를 D001에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 가격·송출·업적 및 경기장, 실행 개요의 시각·대기열·시점, 로컬 사용 안내와 배포 호환 경계를 갱신한다. 설치 진입점과 README는 기존 동작을 유지한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/local-dev-tools.md, docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 10초 안내와 내 시점 조작·가림 및 방향 표시 규칙 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1의 기존 주문 전환과 신규 송출, AC-2의 실제 좌석 관전과 우승 후 복귀.
- **전제조건**: 격리 PostgreSQL 17, 이전 스키마와 빈 설치, 테스트용 두 브라우저 창 및 좌석 상태.
- **성공 후 보장**: 10초 단위의 정확한 순서와 30P 결제, 본인 좌석에서 같은 경기 재생.
- **중요한 실패 후 보장**: 이전 실패 시 거래·상태·업적이 함께 롤백된다. 본인 키가 없을 때 타인의 좌석으로 바뀌지 않는다.
- **의도적으로 지원하지 않는 사례**: 타인 좌석 선택·자유 이동, 구형과 신형 동시 쓰기, 과거 완료 주문 재산정.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 FR-1 | UPDATE | 단위·DB | 잘못된 대기·재생 종료 | tests/marquee-*.test.ts 및 tests/race-*marquee.test.ts의 고정 0/10/20초 시작과 30P 원장 |
| AC-1 FR-1 | ADD | DB·통합 | 중단·재기동·경쟁 시 중복 이전 | tests/marquee-db.test.ts에서 이전 잔여 26/20/6초별 6/0/0초와 다음 10초, 독립 SQL 완료·활동·잔액 |
| AC-2 FR-2 | ADD | 단위·브라우저 | 타인 시점, 잘못된 복귀·가림 | tests/race-arena-camera.test.ts, tests/race-audience.test.ts 및 tests/race-seat-view.test.ts에서 실제 좌석표와 전이 기대값, 화면 대조 |

### 의도적으로 제외하는 테스트

실제 배포·유료 검토·운영 데이터 변경은 제외한다. 테스트 승인 대역과 폐기 DB만 사용한다.

### 검증 실행

- **구현 중**: 01은 pnpm exec tsx --conditions=react-server --test 로 전광판 단위 테스트와 격리 DB 테스트를 각각 실행한다. 02는 카메라·관중 테스트로 46개 좌석의 유효 투영과 자기 키 재배정, 우승/취소/수동 선택을 검증한다.
- **태스크 완료 전**: 각각 pnpm typecheck, pnpm test:race, 변경 파일 ESLint. 01은 이전 스키마에 기존 주문을 넣고 pnpm db:migrate 전후와 실패 후 재시도를 검증한다. 정지·재개, 동시 웹·틱, 25초 이동 뒤 세 번째 5초, 취소 한 번 환급, 10건 칭호 1회와 과거 주문 불변을 독립 SQL로 확인한다. 02는 기존 관중·시점·경기장 회귀 포함.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting.
- **수동/UI 검증**: 01은 신청·대기·개발 도구·재접속 시 30P·10초와 기본 문구, 완료 후 음원 중복 없음을 본다. 02는 360px와 1440px 브라우저, 게스트·로그인, 좌·중·우 앞뒤 열과 만석·배정 전후·연결 복구를 비교한다. 키보드·터치와 시점별 HUD·화면 밖 응원, 추적/우승 연출·다음 경기·홈 회귀를 확인한다. 주 에이전트가 근거를 decisions.md와 비교 보고서에 기록한다.
- **전체 테스트 필요 여부**: Yes — 결제·업적·실시간 화면의 공통 계약이 바뀐다.

- 01 실패 주입 · 격리 DB에서 완료 활동 기록 후 상태 저장 직전 실패를 유발한다. 별도 연결 SQL로 이전 기준, 잔여, 주문 상태·순번, revision, 원장·완료 활동·칭호가 모두 이전과 같은지 확인한다. 실패 원인을 제거하고 두 번 재시도해 완료 활동과 업적이 각각 한 번만 발생함을 확인한다.
- 02 독립 판정 · 실제 좌석표의 x,z 및 아바타 눈높이를 대조하고 트랙 중심과 장애물 상단을 잇는 시야선으로 최소 필요 높이를 별도 계산한다. 가림이 없으면 높이 차이 0, 있으면 보정 직후 통과하되 허용 여유만큼 낮추면 가려지는지 확인한다. 두 창의 시점 변경 전후 SSE 관전 수와 좌석, 세션·베팅 스냅샷, 공개 이벤트 키 집합을 비교해 추가 식별자 노출·쓰기 없음을 확인한다.

- 03 · 기존 카메라·관중 검사를 69석과 70명 이상으로 갱신한다. 각 열의 고유 위치와 중앙 시야선, 두 앞열 가림, 본인 자리·퇴장 승계, 우승 후 복귀를 검사한다. 브라우저에서 데스크톱·모바일 정면과 세 구역 내 시점, 만석과 전광판·응원을 확인한다. 물리 설정은 변경하지 않는다.

- 04 · 기존 카메라 검사에 AC-4 두 화면 크기에서 평상시 기본 트랙의 벨트 투영(반올림 ±2px)을 검증한다. 낙하·측면 이탈과 복귀, 다양한 화면비, 홈, 관중, 전광판과 HUD 관련 기존 검사를 실행하고 3498에서 실제 정면과 모바일을 확인한다.

## 관련 문서

[스펙](spec.md) · [작업](tasks.md) · [결정](decisions.md)
