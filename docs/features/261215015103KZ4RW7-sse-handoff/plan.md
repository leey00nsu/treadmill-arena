# Implementation Plan: sse-handoff

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261215015103KZ4RW7
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261215015103KZ4RW7-sse-handoff/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 출처·시각·원복 검증 기준 반영
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: def52883fa3368e29946a36b08dde237c3454149ed65025aac65ffd02137ab7d
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 14022e562ee26653d9a8bacc3a128c81ffa518b43fcab14e41b9844f380055b2
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

기존 Node HTTP gateway, Next.js SSE, React·EventSource와 PostgreSQL 17을 유지한다. Docker와 Chromium으로 실제 응답과 화면을 대조한다. 추가 서비스·스키마 변경은 없다.

## 아키텍처

### 01 공개 대기 (FR-1)

기존 race의 DRAINING으로 예고하고 SWITCHING에서 정상 이벤트와 관중 집계를 정리한다. 이미 열린 연결에도 전환 신호를 내보낸다. 전환 직후 끊어져 신호가 유실돼도 재접속을 허용한다. gateway는 준비 판정 이후 previous 또는 active+publicPending일 때만 정확한 GET /api/races/events와 기존 readOnly 규칙에 한해 200 text/event-stream, no-store, no-transform, 버퍼링 금지, 즉시 event: handoff (대기만 나타내는 JSON), 2초마다 같은 heartbeat를 보낸다. 일반 프록시 3.5초 제한과 분리한다. 후보·비정상 경로·쓰기 차단은 유지한다.

대기 응답은 upstream 연결·쿠키 전달·개인 이벤트·관중 등록·관전 업적 없이 생성한다. 준비 확인은 프로세스 단위로 공유하고 중첩을 막는다. 활성 공개 확인 후 다시 연결하라는 신호를 주고 끝낸다. 구 서버에서 대기 시 종료 신호 또는 제한 시간에 닫아 재시도시킨다. abort·오류·느린 소비자·종료 때 타이머와 응답을 회수한다. 대기가 이전 잠금 해제를 지연시키지 않는다. 실제 중계는 새 GET에서 기존 observer의 출처·세션을 재검증한다.

### 02 화면 보존 (FR-2)

controller에서 연결 정리와 화면 초기화를 분리한다. DRAINING 경기와 결과·취소 15초 진행 후 SWITCHING, handoff 또는 예고 중 단절에서 마지막 공개 장면과 결과를 동결한다. 예고 중 연결만 끊기면 current로 현재 경기를 재확인한다. 예고 누락 시에도 재접속 첫 신호까지 마지막 화면을 보존한다. 대기 중 안내만 겹쳐 표시하고 LIVE, 이전 조작·베팅·응원 및 개인 좌석·일시 효과는 비활성화한다. 화면 없는 신규 진입은 기존 안내 문서를 따른다.

하나의 연결 세대와 재시도 타이머를 두고 오래된 콜백을 무시한다. handoff는 연결 감시만 갱신하고 최초 대기 시작 30초는 유지한다. 장기화 시 수동 재시도와 제한된 자동 백오프를 병행한다. 숨김·오프라인·unmount에서는 자원을 회수하고 복귀 시 재동기화한다. 세션 변경 시 개인 상태를 폐기한다. 대기 종료 또는 신호 유실 시 readyVersion과 current 대조로 공개 확인과 버전을 검증한다. 같은 direct 소스 SHA와 동일한 .next/BUILD_ID가 모두 확인된 컨테이너 UUID 교체는 기존 문서를 유지한다. 다른 SHA·빌드 ID 또는 미상은 claimReload를 거쳐 대상당 최대 1회, 저장소 불가 시 수동 안내로 제한한다. 구 클라이언트는 기존 준비 확인·복구 경로를 유지한다.

정상 재접속 후 경기 ID·버전과 시계 표본을 current와 맞추고 sequence 기준을 새로 잡는다. 새 audience-self 및 roster, metrics, pool, marquee를 반영하고 과거 응원·사운드·알림은 재생하지 않는다. 거래 POST 자동 재전송 금지. 대기 종료와 베팅 개방은 기존 공개 확인 규칙을 따른다.

### 03 인계 연습

격리 프록시에서 구 서버와 신규 서버 각각에 대기 GET을 보내고 기존 구독 종료부터 첫 신호, 정상 race까지 기록한다. 기존 공개 확인 지연·쓰기 차단·원복 실험에 브라우저 관측을 결합한다.

## 파일 구조

- 01 scripts/runtime/{gateway,supervisor}.ts (준비 응답에 해당 이미지의 검증된 BUILD_ID만 선택적으로 추가하고 클라이언트는 최초 정상 준비 표본과 대조)와 필요시 인접 대기 모듈, src/features/race-lifecycle/stream.ts, tests/race-deployment.test.ts와 race-stream.test.ts
- 02 src/features/arena-playback/{controller,runtime-update,sync,audience}.ts 및 arena.tsx, landing-broadcast.tsx, update-notice.tsx와 관련 표시 컴포넌트, tests/race-landing.test.ts와 race-arena-sync.test.ts
- 03 scripts/runtime/verify.mjs 및 verify-{stream,browser,direct,public}.mjs 등 기존 로컬 검증 도구. 항목별 공용 문서는 tasks.md에 연결한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 대기 응답의 신뢰 경계와 재구독 시점 및 문서 호환성 판정을 정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 전환 중 관전, SSE 상태와 운영 확인 절차가 달라진다. 설치 진입점과 개발 규칙, 디자인 토큰은 유지하며 해당 문서의 충돌은 발견되지 않았다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

추가 API·보안·배포 문서는 없고 위 세 문서가 해당 계약을 소유한다.

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~4 정상 교체와 대기, 자동 복귀, 실패 후 원복.
- **전제조건**: 라우팅 검사와 활성 검사를 분리한 두 서버, 격리 DB와 공유 리플레이.
- **성공 후 보장**: 최신 상태, 탭당 정상 중계 하나, 60초 베팅, 대기 중 부작용 없음.
- **중요한 실패 후 보장**: 장기 장애 안내, 안전한 재시도, 쓰기 차단 및 보호 정보 폐기.
- **의도적으로 지원하지 않는 사례**: 영구 TCP 연결, 외부 네트워크 단절 시 무오류, 이전 구현의 최초 교체까지 503 제거.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-1·3·4 | UPDATE | 단위·통합 | 후보 노출·관중 오집계·종료 지연 | 실제 HTTP 상태와 두 프레임, upstream·observer 호출 0, abort 후 핸들 수, 잘못된 경로 거부 |
| 02 AC-2~4 | UPDATE | 단위 | 화면 초기화·중복 효과·재로드 반복 | 가짜 시간 29/30/42초, 누락 신호, 이전 세대·세션 교체·탭·저장소 실패에서 화면 상태, 소스·재로드·오디오·POST 횟수 |
| 03 AC-1~4 | UPDATE | Docker·E2E | 결과 단축·교착·중복 좌석 | 실제 응답과 DOM, 탐색 수, DB 경기·관전·원장, 관중 수와 스트림 비교 |

### 인계와 원복 합격 기준

- 01 대기 헤더 송신 전 supervisor가 검증한 BETTER_AUTH_URL origin과 대조한다. Origin이 없으면 공개 GET은 허용하되 Origin 불일치·null·중복이나 모순된 Sec-Fetch-Site, 외부 Referer는 403, 대기 핸들·상류 중계 요청 0을 검증한다. Host를 신뢰하지 않는다. 정상 브라우저 및 헤더 없는 공개 관측도 시험한다.
- 03 verify-public.mjs에서 동일 세대 DB public_confirmed_at ≤ races.created_at, betting_ends_at - created_at = 60초 및 마감 - 공개 확인 ≥ 60초를 확인한다. 미확인 때 신규 편성 0, 클라이언트 첫 응답 잔여시간과 구분한다.
- 03 후보 B가 준비에 실패하거나 공개 확인 전 사라지면 기존 정상 A 인수 후 DB 단일 소유와 현재 경기·정산 보존, 새 경기 중복 0, A 버전으로 HTTP·SSE 일치, 탭당 정상 구독 1, 동일 A 문서 재로드 0 및 다른 빌드에서 복귀 시 대상별 최대 1회를 요구한다. 결과·취소 표시 시간은 각각 상태 진입과 이탈의 DB 시각 및 화면 전환 기록으로 확인한다.

### 의도적으로 제외하는 테스트

실서비스 배포·실계정 결제·외부 장애 주입은 로컬 계약에서 제외한다. 별도 상시 벤치마크를 추가하지 않는다.

### 검증 실행

- **구현 중**: 01 pnpm exec tsx --test tests/race-{deployment,stream}.test.ts 및 pnpm build:init, 02 pnpm exec tsx --test tests/race-{landing,arena-sync}.test.ts, 03 아래 격리 실행. 의존성은 pnpm install --frozen-lockfile로 준비한다.
- **태스크 완료 전**: 각 pnpm typecheck 및 git diff --check, 해당 검사 결과를 기록한다.
- **Feature 완료 전**: 설정된 pnpm lint, typecheck, build, test:auth, test:props, test:race, test:wallet, test:betting 각 실행. 전체 빌드 포함.
- **수동/UI 검증**: Chromium 홈과 로그인 경기장을 열고 전환 전·중·후 DOM과 네트워크를 확인한다. 정상/취소 결과 15초 이상, pending 42초, 새 탭, 숨김 복귀, 오프라인, 실패 원복, 기존 클라이언트 혼합을 구분한다. 같은 빌드 문서 탐색 증가 0, 변경 시 최대 1, 추가 POST·중복 효과 0, 가입자와 본인 좌석 일치, 경기 ID와 버전 및 서버 마감 시각을 DB와 대조한다.
- **전체 테스트 필요 여부**: Yes — 중계와 베팅·인증이 연결돼 있다.

측정은 주 에이전트가 구현 전 9854f7f와 최종 후보에서 같은 호스트·Docker·PG17·로컬 프록시를 사용한다. 루트에서 docker build --build-arg SOURCE_COMMIT=<40자리 SHA> -t <전용 태그> . 로 두 이미지 준비 후 RUNTIME_TEST_IMAGE_A, RUNTIME_TEST_IMAGE_B, RUNTIME_TEST_PLAYWRIGHT(모듈 절대경로)를 설정하고 node scripts/runtime/verify.mjs 실행. 동일 이미지의 컨테이너 교체와 다른 소스 이미지 교체를 구분한다. 전후 공통 임시 관측기로 정상 교체 각각 3회, 워밍업 1경기 후 탭 2개와 비로그인 관측 1개, 캐시 비활성, 공개 3경로 1초 간격, SSE 종료 후 1.2초 간격 재접속, HTTP 응답 및 SSE 시도별 요청부터 첫 유효 handoff 또는 race 프레임까지만 4.5초 제한(연결 수명에는 미적용), 기존 연결 종료부터 첫 유효 프레임과 current에 경기 ID·버전이 일치하는 최초 정상 race까지 각각 독립 측정, 90초 내 불일치는 실패로 기록하는 조건을 고정한다. 장애 주입과 정상 표본을 분리한다. 첫 신호 및 정상 race 공백 ms의 각 값과 중앙값·범위, 5xx·시간 초과·중복 건수(목표 0), 핸들·메모리·CPU 추세와 편차, 절대·상대 변화 및 환경 차이를 decisions.md Performance Evidence와 artifacts/performance/ 원본 및 비교 HTML에 기록한다. 운영 6.185초 1회는 별도 참고값이다.

## 관련 문서

[Spec](spec.md) · [결정](decisions.md) · [태스크](tasks.md)
