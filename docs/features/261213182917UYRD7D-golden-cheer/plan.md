# Implementation Plan: golden-cheer

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261213182917UYRD7D
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-13
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261213182917UYRD7D-golden-cheer/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: approve
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 76156a45173f53b608818a06e52cd315cd55f1acdcef969f2a38955b918f7426
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: ded41b3b77ce00a4f1ee18e2d72b2c113bb760b7ca7eafae5a6a0047df5ecb70
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

Next.js Route Handler와 기존 SSE, PostgreSQL 17과 Drizzle, React·CSS Modules와 Web Audio를 유지한다. 물리 워커와 배당에는 영향이 없다. 새 의존성이나 환경변수는 없다.

## 아키텍처

1. AC-1~3·6. achievement_reaction에 황금 구분과 긍정 문구를 추가한다. 기존 행은 무료로 보존하고 황금만 계정·경기 부분 유일 인덱스 및 문구 제약으로 보호한다. 계정·요청 UUID 기본키와 원장 GOLDEN_CHEER + 경기 키를 사용한다. 반응 활동 한 건에서 기존 응원과 별도 황금 누적을 각각 한 번 올린다. 10번째 성공에 title-golden-voice 영웅 칭호만 지급한다. 이전 버전 진행도·미처리 활동·소유·장착·알림을 보존한다.
2. AC-1·3·4·6·7·9. 기존 무료 요청은 호환한다. 황금 POST는 서버 가격 10P 고정, 클라이언트의 예상 가격 불일치·야유·임의 문구를 거절한다. 계정 잠금 → 경기·세션 공유 잠금 → 동일 요청 확인 → 새 요청에만 현재 시각 기준 세션·좌석 증명·RACING·대상 생존·공통 3000ms·경기별 사용·잔액 검증 → 조건부 차감·원장·반응·업적 원자 커밋 순이다. 실패는 전체 롤백한다. 인증된 같은 내용의 재시도는 종료 뒤에도 기존 결과를 돌려주고 키 재사용 충돌은 거절한다. 커밋 직후 최초 성공만 SSE를 발행한다. 좌석 혼잡과 남은 4초는 판단에 쓰지 않는다.
3. AC-4·7~9. 공개 이벤트에는 기존 공개 정보, 장착 아바타·칭호 스냅샷과 요청 UUID의 단방향 공개 식별값을 담는다. 발신 창은 같은 값을 미리 계산하고 발신 좌석과 함께 대조한다. 원본 UUID·세션·proof·잔액·계정 ID는 보내지 않는다. 창별로 지난 이벤트를 경기 교체까지 기억한다. HTTP 성공은 연출을 추가하지 않는다. SSE 유실은 재방송하지 않는다.
4. AC-2·3·7. 문구 창을 열 때 경기·대상·비용을 고정한다. 클릭 시 즉시 본인 연출과 10P 임시 잔액을 표시한다. 계정·경기·요청 단위로 중복 입력을 막고 확인 중 지갑 갱신과 임시 차감을 중첩하지 않는다. 본인 전용 no-store 조회로 사용 여부·요청 일치·최신 공통 제한을 확인하고 기존 지갑·내역·업적을 갱신한다. 네트워크 유실·503·조회 미발견만으로 거절로 단정하지 않는다. 같은 키로 재시도하고 필요 시 잠금 아래 결과를 재확인한다. 확정 거절만 연출·예약음을 취소하고 최신 상태와 사유를 표시한다. 결과 전환에도 확인을 계속하되 새 경기에는 이전 연출을 차단한다. 계정 전환 시 이전 요청과 재시도·지갑 응답을 무효화한다.
5. AC-4·5·7~9. 화면별 순수 상태 기계가 수신 순서·남은 표시 시간·음향 시작 여부를 보존한다. 화면 투영 좌표와 HUD·결과·조작부 제외 영역, 실제 말풍선 크기를 사용해 본인부터 좌석 위·상하좌우·가장자리 후보를 배치한다. 화면 밖은 방향을, 옮긴 경우 연결선을 표기한다. 자리가 모자라면 최근 타인부터 보류하고 남은 시간을 신규보다 먼저 복원한다. 일반 반응은 기존 수명·겹침을 유지하며 황금과 분리한다. 표시 중에만 4000ms를 차감한다. 각 구역 최대 한 건으로, 카메라·리사이즈·결과 전환에도 시간과 음향은 이어진다. 다음 경기에서 전부 비운다. 재접속과 홈에는 과거 연출을 보내지 않는다.

6. AC-8·10. 좌석 좌표와 입장 우선순위를 분리한다. 중앙·좌·우·중앙을 반복하고 소진된 구역은 생략한다. 퇴장 후에는 기존 좌석을 고정하고 빈 우선 좌석부터 배정한다. 각 창의 실제 배치를 읽어 전송 또는 수신 시 구역을 확정한다. 대기는 좌우 방향, 미상은 중앙이다. 구역별 선두만 측정하고 본인 우선으로 표시한다. 공간 부족 시 배치 가능한 다른 구역까지 막지 않도록 후보 조합을 비교한다. 동일 구역 선점 시 기존 말풍선의 남은 시간과 재생 이력을 보존한다. 구역은 카메라 좌표와 독립적이다. 서버 접수·요금·SSE 형식은 유지한다.

06부터 기존 황금 합성음과 일반 문구 사용을 대체한다. golden 표시와 기존 WIN·HOLD_ON·ALL_IN·PUSH를 조합해 각각 🔮·✨·🙏·💥로 해석한다. 선택창과 발신·수신 레이어가 같은 전용 사전을 사용하고, 긴 문구는 실제 줄바꿈 크기로 구역별 배치를 검사한다. 일반 반응과 DB·SSE 형식은 유지한다.
관중 믹서에서 비교본 MP3 세 개를 미리 디코딩하고 각 gain을 적용한다. 첫 표시 시 재생 가능한 후보 중 마지막 실제 재생을 제외해 균등 추첨한다. 대안이 없으면 무음으로 처리한다. 승인 에코·복원·늦은 로드로 재생하지 않고 기존 음소거·우승 우선순위와 중첩 제한을 지킨다.

07 AC-4·12. 경기장 레이어의 실제 너비·높이와 관중의 화면 밖 투영 여부를 측정 전에 반영한다. 변경 전 일반 응원의 CSS 규칙을 황금 본문에 적용한다. 기본 clamp(13px,1.6cqw,17px), 폭 700 미만 또는 높이 300 미만은 clamp(12px,3.6cqw,16px), 폭 335 미만 또는 높이 230 미만은 12px, 방향 표시 시 13px 우선이다. 일반·야유는 같은 순서로 11~14px, 11~13px, 11px, 11px로 줄인다. 작성자 최소 11px, 긴 황금 문구 줄바꿈, 비례 축소한 아바타와 테두리·꼬리·여백을 포함한 실제 크기로 기존 배치를 유지한다. 좌석·시점 변경과 도킹에서 크기 진동이 없어야 한다. 기존 표시 계층 내부 조정으로 D002의 구역별 순서를 유지한다.

## 파일 구조

- 01 src/shared/db/schema.ts, drizzle/0011 및 meta, src/entities/achievements, src/entities/collection, src/features/achievements. 황금 기록과 111개 보상 계약, 제품 문서.
- 02 src/shared/cheers.ts, src/features/race-lifecycle/{cheers,current.server,stream}.ts, src/app/api/races/cheers, 기존 wallet/ledger 재사용. 비공개 확인과 공개 송출, 운영 문서.
- 03 src/features/arena-playback/golden-*.ts. 화면별 표시 순서·위치와 전송 상태의 순수 로직. 04에서 연결할 입력과 표시·중지 신호를 분리한다.
- 04 src/features/arena-playback의 cheers.tsx, arena.tsx, controller.ts, audience-layer.tsx, cheer-board.ts, arena-audio.ts 및 관련 CSS·지갑 동기화. 07에서 크기를 조정하는 금색 말풍선·좌석 조명·픽셀 폭죽과 관중 채널의 짧은 합성 나팔음을 표시 시 한 번 시작한다. 무음과 동작 줄이기를 반영하고 디자인 문서를 갱신한다.

- 05 src/features/arena-playback/{audience,seating,golden-board,golden-layout,controller}.ts 및 arena.tsx, golden-layer.tsx, 필요 시 관중 투영 연결부 수정. 제품·경기 운영·디자인 문서 세 곳의 좌석 규칙과 기기별 상한을 갱신한다.

- 06 src/shared/cheers.ts, src/features/arena-playback/ 내 golden-controls·golden-layer·배치·관련 CSS, src/shared/ui/pixel/effect-audio.ts 및 관련 오디오 모듈, public/pixel/audio/의 선정 MP3 세 개, 아래 기존 테스트와 공용 문서를 갱신한다.

- 07 src/features/arena-playback/{cheers.module.css,golden-layer.module.css,golden-layer.tsx}와 필요 시 cheers.tsx 및 배치 관련 모듈. PRD·디자인 시스템에서 1.5배를 대체하고 경기 흐름 문서에는 관전자별 크기와 대기 관계를 반영한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 영속 접수와 화면별 연출의 일관성 경계를 정한다. D002는 구역 배정 시점과 표시 우선순위를 다룬다. D003은 전용 사전과 재생 기준을 정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 제품의 소비·보상, 접수 및 방송 계약과 경기장 연출 규칙이 달라진다. 설치·실행 진입점은 그대로이며 알려진 안내 불일치가 없다. 마이그레이션 후 웹과 경주 워커를 함께 갱신한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:designs/design-system.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| api-data-contract | UPDATE | docs:prd/race-lifecycle-overview.md | 개인 조회와 공개 이벤트 경계 |
| design-system-ux | UPDATE | docs:designs/design-system.md | 발신 즉시 표시와 겹침 방지 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~12 말풍선 축소와 전용 음원, 무료 반응과 황금 전송, 경기별 1회, 관전자별 순차 표시와 누적 보상.
- **전제조건**: 활성 경기장 관중의 유효 세션과 생존 대상, 최소 10P. 관전은 비로그인 가능.
- **성공 후 보장**: 10P 한 번 차감, 원장·활동 각 한 건, 최초 접수만 방송하고 발신 창은 한 번만 연출한다.
- **중요한 실패 후 보장**: 거절은 부작용 없이 복원하고 통신 유실은 미확정으로 분리한다.
- **의도적으로 지원하지 않는 사례**: 유료 충전, 황금 야유, 과거 방송 재생, 모든 관전자의 동시 표시 보장.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-6 FR-3 | UPDATE | 단위·통합 | 무료 반응 오집계, 이전 진행도 유실 | tests/{achievements,achievements-db,collection,collection-db,achievement-presentation,achievement-notifications,achievement-api}.test.ts 중 관련 검증. 9·10·11회와 중복, 111개 중 칭호 89·아바타 22, 미공개 3종, 장착 불변 |
| 02 AC-1·3·6·7·9 | UPDATE | 통합 | 동시 차감, 거절 후 제한 연장, 개인정보 노출 | tests/{race-cheers,achievements-db}.test.ts. 두 탭·무료 경합, 9P·10P, 2999/3000ms, 종료 직전과 직후, 세션·좌석·탈락·잘못된 문구, 요청 재시도·충돌과 강제 실패에서 DB 행·방송 건수·공개 필드를 직접 대조 |
| 03 AC-4·5·7~9 | ADD | 단위 | 응답 역전, 대기 손실·음향 반복 | tests/race-golden-*.test.ts 고정 시계·사각형. 구역별 수신 순서와 동시 배치, 본인 선점·복원, 경계 충돌 0, 3999/4000ms, 거절·유실·계정 전환·결과와 새 경기 |
| 04 AC-1~9 | UPDATE | 단위·통합 | 기존 무료·오디오·SSE 회귀 | tests/{race-cheer-display,race-audience,race-arena-events,race-arena-audio}.test.ts 중 관련 검증과 아래 실제 화면 대조 |
| 05 AC-4·5·8~10 FR-2 | UPDATE | 단위·통합 | 중앙 편중, 다른 구역 대기 차단, 선점 중 수명 손실 | tests/{race-audience,race-golden-cheer,race-cheer-display}.test.ts 및 기존 좌석 순서에 의존하는 tests/race-*.test.ts. 3·8·46·47명, 퇴장·재입장·본인 우선, 대기자 좌우 방향, 미상은 중앙, 대기 중 퇴장·좌석 이동·시점 변경 후에도 첫 구역과 순서 유지, 넉넉한 모바일에서 세 구역 3건 동시 표시, 중앙 ABC·좌 D·우 E에서 ADE→B→C, 동일 구역 선점 복원·음향 1회, 좁은 화면 보류와 결과·새 경기 초기화 |
| 06 AC-11 FR-1·2 | UPDATE | 단위·통합 | 잘못된 문구와 반복음, 잘림 | tests/race-*.test.ts 중 관련 표시·배치·오디오·응원 검증과 tests/pixel-effects.test.ts. 네 문구 리터럴과 일반 8개 불변, 가짜 오디오로 3종 선택과 연속 중복 방지·실패·음소거·에코·우승 우선, 비교본 SHA와 gain 대조 |
| 07 AC-4·5·12 FR-2 | UPDATE | 기존 배치 테스트·브라우저 | 축소 후 잘림, 방향 오차, 대기 누락 | tests/race-golden-cheer.test.ts 및 관련 tests/race-cheer-display.test.ts의 합성 크기를 새 사례로 보완하고 기존 혼잡 사례를 보존한다. 3구역·일반 공존·4초·재생 중복 없음, 실제 Chrome은 아래 절차로 검증한다. |

- 02 차감 직후·원장 기록 직후·업적 활동 기록 중 각각 실패를 주입한다. 잔액과 기존 제한 시각 불변, 신규 원장·반응·업적·방송 0건과 동일 요청 재시도 성공을 확인한다. 황금 성공 3000ms 뒤 무료 허용, 무료 성공 2999ms 뒤 황금 거절과 3000ms 허용을 고정 시각으로 구분한다.
- 03·04 본인 연출 종료 뒤 지연된 동일 SSE의 추가 표시·효과음 0회, 같은 계정 다른 탭의 별도 전송 표시 1회를 각각 확인한다.

### 의도적으로 제외하는 테스트

- Web Audio 파형과 WebGL 렌더러 자체, 픽셀 단위 스냅샷 및 외부 계정 로그인 자동화는 제외한다.

### 검증 실행

- 07 pnpm test:race, pnpm typecheck, 변경 TS·TSX pnpm exec eslint, git diff --check. 메인 담당자가 격리 Chrome에서 320·390·1440px, 정면·탑뷰와 가장자리의 계산된 본문·작성자 크기, 아바타, 긴 문구와 일반·야유, 겹침 및 크기 변경 후 재배치를 확인한다. 동일 레이서·문구의 실제 경계 상자 면적을 변경 전후 비교하고 결과를 decisions.md에 기록한다. CSS 리터럴 검사로 화면 검증을 대신하지 않는다.

- 06 pnpm test:race, pnpm exec tsx --test tests/pixel-effects.test.ts, pnpm typecheck, 변경 TS·TSX pnpm exec eslint. 메인 담당자가 격리 Chrome에서 데스크톱 및 390·320px 선택창과 실제 발신·관전·대기 표시의 레이서명·문구·구역 간 겹침·잘림을 점검한다.

- **구현 중**: Node 22·pnpm 10. 01 pnpm test:wallet 및 pnpm exec tsx --conditions=react-server --test tests/achievement-*.test.ts. 격리 PostgreSQL 17에서 0010 기존 무료 행과 보상 보존, 실패 시 이력·부분 적용 없음, 정상 적용 후 재실행, pnpm test:achievements:db 및 pnpm test:collection:db. 02 pnpm exec tsx --test tests/race-cheers.test.ts 및 격리 pnpm test:achievements:db, pnpm test:wallet:db, pnpm test:betting:db. 03 pnpm exec tsx --test tests/race-golden-*.test.ts. 04 pnpm test:race 및 pnpm test:wallet. 05 pnpm test:race 및 변경 파일 검사.
- **태스크 완료 전**: 변경 파일 pnpm exec eslint, pnpm typecheck, git diff --check. DB는 임시 컨테이너만 사용한다.
- **Feature 완료 전**: 설정된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 및 docs-audit --enforce. DB·브라우저 검증은 담당자가 별도 증거를 기록한다.
- **수동/UI 검증**: 담당자가 격리 앱에서 320·390·1440px, 로그인·비로그인, 열기·닫기·대상 탈락·30→20P, 응답 지연·거절·유실과 방송 역전, 5건 인접 좌석·시점 전환·화면 밖·결과 지속·새 경기 초기화·무료 공존·음량·동작 줄이기·홈을 확인한다. 05는 격리 경기장에 여러 계정을 연결하여 동일 구역 및 혼합 구역, 본인 즉시 표시와 1440·390·320px에서 겹침 여부와 공간이 충분한 모바일에서 3개 표시를 대조한다. 실제 경로와 합성 입력을 구분해 기록한다.
- **전체 테스트 필요 여부**: Yes — 지갑, 수집, 경기 워커와 공개 관전의 계약이 함께 바뀐다.

## 관련 문서

- [스펙](spec.md) · [결정](decisions.md) · [태스크](tasks.md)
