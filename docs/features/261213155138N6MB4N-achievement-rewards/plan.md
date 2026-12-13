# Implementation Plan: achievement-rewards

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261213155138N6MB4N
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-13
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261213155138N6MB4N-achievement-rewards/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 원본 롤백·계정별 격리·히든 단서 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: e131f430b009974a7a87bd13a2efeed2c61f8684cedf6f59ae1a3be60b4462f4
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 6de5e6ed7a90ce4f31e78983b551462d9bd6bcbfc9dd8e496b46fe0c4fe2fb82
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 판정 | TypeScript 순수 함수와 서버 전용 목록 | FR-3의 규칙을 화면과 분리하고 정산과 조회에서 같은 식별자를 사용한다. |
| 기록 | PostgreSQL 17, Drizzle, 기존 경주 프로세스 | 원본 작업과 처리 대상을 한 트랜잭션에 쓰고 실패한 지급을 재시도한다. |
| 화면 | Next.js App Router, 기존 픽셀 컴포넌트와 Web Audio | 계정 메뉴, 보관함, 관중 외형, 접근성 및 음량 설정을 재사용한다. |

## 아키텍처

### 목록과 계산

[확정 목록](spec.md)의 110행을 안정적인 ID에 매핑한다. 기존 19개 보상 키와 등급을 유지하고 신규 칭호 72개와 아바타 19개를 더한다. 미출시 활동 4종은 계속 제외한다. 조건과 판정기를 클라이언트 번들에 넣지 않는다. 공개 항목과 서버 내부 전체 목록을 분리한다. 자료형의 coming_soon과 공개 카탈로그만 쓰는 소유 판정을 함께 교체한다. 공개 목록에서 숨긴 보상도 서버가 실제 획득을 확인하면 소유·장착할 수 있다.

베팅은 취소를 제외한 본인의 정산 순서로 센다. 미참여는 건너뛰며 동일 경기의 추가 접수는 한 번이다. 연승·연패에는 기존 승무패 기준을 적용하고 순위 패턴은 무승부도 실제 순위로 센다. 승리와 1위를 구분한다. 100P 이상 ALL-IN은 개별 성공 영수증의 allIn과 amount를 모두 확인한다. ‘취향 확실’은 해당 경기 첫 베팅 승인 시점의 아바타와 칭호를 기록한다. 첫 탈락은 최소 탈락 틱 동률을 포함한다. 팬덤과 트랙, 히든은 선택한 출전 ID를 기준으로 판정한다.

### 활동과 보상

계정 잠금 후 원본 작업과 함께 고유 활동 키(유형, 계정, 원본 ID)를 기록한다. 승인된 활동의 결과와 당시 잔액·필요한 장착 등 변할 수 있는 사실을 저장한다. 새 기록만 소비하고 기존 계정의 과거 최다 연승, 누적 승수, 원장을 시작값으로 가져오지 않는다. 소유 수는 무료 기본 4종 및 실소유 상품을 종류별 고유 ID로 센다. KST 출석 수령일만 센다. 단순 접속과 중복 수령은 제외한다.

경주 프로세스의 독립된 제한 배치가 계정별 미처리 활동을 발생 순서로 읽는다. 동일 계정은 기존 지갑과 같은 잠금 순서를 사용하고 앞선 미처리 건을 넘지 않는다. 진행 상태, 계정·업적 유일 완료 행, collection_ownership, 알림과 처리 완료를 함께 커밋한다. 완료 행이 새로 생긴 경우만 지급하며 소유 수나 다른 완료 개수로 파생되는 보상은 같은 처리 안에서 더 이상 변화가 없을 때까지 계산한다. 자기 자신은 세지 않는다. 원래 달성 시각을 유지하고 장착·포인트는 변경하지 않는다. 기록 실패는 원본과 롤백하고 지급 실패는 처리 전으로 되돌려 재시도한다. 반복 오류는 다른 계정·정산·경주 루프를 막지 않도록 지연 재시도하고 비식별 오류와 남은 건수를 남긴다. 목록 버전과 처리 키는 보존하고 완료된 상세 입력은 재처리 방지가 가능한 시점에 정리한다.

### 경기·지갑·상점

publication.ts가 검증한 충돌에서 원본을 분리하기 전에 기존 최고 강도(strength100 ≥ 600)인 이벤트마다 관련 레이서별로 1회 센다. 벽 자체는 레이서가 아니다. 인라인·외부 파일 모두 동일한 서버 요약만 경기와 함께 저장한다. 누락 시 달성을 추측하지 않는다. 재생 파일·공개 스냅샷은 그대로 두며 공식 종료 전에 결과를 드러내지 않는다. settleOldest에서 확정 순위, 출전 명단, 트랙, 종료·탈락 틱, 마감 풀, 베팅·지급액을 연결한다. 0P 출전은 최저액 비교에서 빼고 양수 대상이 최소 둘일 때 공동 최저도 인정한다. 환불은 제외한다. 지급액 0인 패배도 원장 입금과 독립적으로 정산 직후 잔액과 미정산 여부를 확인한다. 구제와 파산은 각각 기록한다. 출석·구제·구매·장착은 성공 시에만 기록하고 구제 이후 실제 입금으로 잔액이 회복된 시점을 확인한다.

### 관중과 관전

응원 수신기의 기존 세션·좌석·쿨타임·생존 검사를 유지한다. 클라이언트가 한 동작당 요청 ID를 생성하고 재시도에 재사용한다. 계정별 중복 및 3초 제한을 서버에서 직렬화해 저장 성공 후 방송한다. 재시도는 다시 송출하거나 집계하지 않는다. 반응 유형·대상·서버 관전 시각을 보존하고 방송 실패와 수락 실패를 구분한다. 응원단장은 응원만, 분위기 메이커는 야유 포함이다. 주행 종료 후 정상 경기만 응원 대상과 결과를 결합한다. 베팅하지 않은 응원도 포함한다. 야유 직후 탈락은 수락 이후 관전 시간 3초 이하로 판정한다. 한 경기에서 여러 번 조건을 만족해도 경기 단위 업적은 1회다. 종료 시점과 수락의 경합은 경기별 처리 장벽으로 누락을 방지한다.

공식 주행 중 로그인한 /arena가 처음 보이면 경기장 SSE 연결 증명과 경기 ID로 1회 요청한다. 출발, 중간 입장, 연장전, visibilitychange 복귀와 연결 준비가 늦은 경우 모두 같은 조건을 평가한다. 주행 종료 이후 처음 보인 화면에서는 요청하지 않는다. 전송 중·성공 상태는 계정과 경기별로 관리하고 즉시 이탈 시에도 전송을 마치도록 한다. 서버는 세션·경기·연결 증명과 공식 주행 구간을 확인한다. 가시성은 브라우저 신호에 의존한다. 기존 활동의 계정·종류·경기 유일 키로 여러 탭과 재전송을 중복 처리하지 않는다. 관전 시간·구간·주기 보고를 제거하고 응원과 야유의 경기 시각은 유지한다.

### 화면과 공개 범위

본인만 사용하는 /me/achievements와 /api/achievements를 둔다. 계정 메뉴와 /me에서 연결한다. 기존 세션·동일 출처·변경된 계정 검사와 개인 응답 no-store를 따른다. 사용자가 제출한 계정 ID·진행도·보상은 신뢰하지 않는다. 대표 목록은 고유한 본인 달성 ID 0~3개를 순서대로 한 번에 교체한다. 전체 가입 계정 대비 해당 완료 계정 비율을 집계하고 분모 0을 처리한다. 미획득 히든은 익명 잠금 칸으로만 보인다. ID·조건·상품 매핑·진행 단서를 페이지 초기 데이터, 상점, 응답과 정적 번들에 싣지 않는다. 타인이 장착해 공개한 외형은 렌더링하되 조건·소유 내역은 공개하지 않는다.

목록은 전체와 8개 분류, 진행 수치·달성일·보상 미리보기·획득 비율을 제공한다. 보관함 장착은 명시적 선택으로만 바뀐다. 신규 완료는 활성 화면에서 본인 전용으로 조회하고 계정·완료별 알림을 한 탭이 선점한다. 업적마다 보상 1종을 별도 알림으로 보여주고 표시 확인과 재접속을 구분한다. 기존 효과음 채널과 무음, 동작 줄이기를 지키며 홈 자동 재생은 없다. 계정 전환 시 이전 요청과 화면·음향 예약을 폐기한다.

## 파일 구조

- 01: src/entities/achievements/ 내부 목록·규칙, src/entities/collection/catalog.ts의 기존 키 대응, tests/achievements.test.ts. 서버 판정 모듈은 경주 Node16 빌드에서도 동작하도록 상대 경로를 사용하고 웹 전용 모듈과 분리한다.
- 02: src/shared/db/schema.ts, drizzle/ SQL·메타데이터, src/entities/achievements/ 저장·재처리, src/features/race-lifecycle/main.ts, tests/achievements-db.test.ts, package.json 검사 연결. 후속 활동·관전·알림·대표 슬롯 및 경기 요약에 필요한 스키마를 여기서 생성한다.
- 03: src/entities/{betting,wallet,collection}/, src/features/race-lifecycle/{publication,store}.ts, tests/achievements-db.test.ts, tests/race-achievement-facts.test.ts.
- 04: src/features/{race-lifecycle,arena-playback}/, src/shared/cheers.ts, src/app/api/races/, tests/race-cheers.test.ts, tests/race-achievement-view.test.ts, tests/achievements-db.test.ts.
- 05: src/app/api/{achievements,collection}/, src/entities/{achievements,collection}/, src/app/{page,arena/page,shop/page,me/page}.tsx, current.server.ts의 공개 외형, tests/{collection,collection-db,achievement-api,achievements-db}.test.ts.
- 06: src/app/me/achievements/, src/features/{achievements,player-profile,collection,arena-playback}/, 계정 메뉴, public/pixel/collection.svg 및 관련 픽셀 UI, tests/achievement-presentation.test.ts.
- 07: src/app/와 src/features/achievements/ 알림 연결, src/shared/ui/pixel/ 음향, tests/achievement-notifications.test.ts. 공용 UI는 도메인 규칙을 가져오지 않는다.

- 08: src/features/{race-lifecycle,arena-playback}/, src/shared/cheers.ts, src/app/api/races/views/, src/shared/db/schema.ts, drizzle/ 후속 마이그레이션, tests/{race-achievement-view,achievements-db}.test.ts. 구간·세션 테이블만 제거하며 기존 마이그레이션 이력과 활동·보상은 보존한다.

- 09: src/entities/{achievements,collection}/, src/features/{achievements,collection,player-profile}/ 및 tests/achievement*.test.ts, tests/collection*.test.ts. 기존 107개 외형 ID·등급과 기존 100개 업적 ID를 유지하고 분리한 7개와 신규 칭호용 3개에 고유 ID를 부여한다. 기존 테스트 소유는 보존하고 이미 소유한 보상은 건너뛰되 새 달성·알림은 중복 없이 기록한다. 과거 기록 일괄 소급은 하지 않는다. 01~08의 복합 지급 사례는 09에서 단일 지급과 복수 업적 동시 달성 사례로 교체한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 원본 활동과 지급의 트랜잭션 경계, 서버 시계, 미공개 정보의 분리를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 준비 중 문구와 공개 목록, 기존 실행 개요의 경기 기록·정산 복구 및 인증 개요의 소유·권한 계약을 갱신한다. 기존 경주 프로세스, 기존 DB 마이그레이션 절차와 웹 실행 명령을 유지하며 별도 서비스나 필수 환경 변수가 없어 온보딩 변경은 없다. 개발 원칙과 사용자 규칙은 그대로 따른다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/authentication-overview.md, docs:designs/design-system.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 잠금·대표·진행·알림과 음향 접근성 |
| api-data-contract | UPDATE | docs:prd/authentication-overview.md | 개인 조회·변경·숨김 및 소유 범위 |
| observability | UPDATE | docs:prd/race-lifecycle-overview.md | 처리 지연·재처리, 주행 중 관전 확인과 중복 방지 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~9의 110개 업적과 110개 외형 지급, 본인 조회·대표·알림 및 관전.
- **전제조건**: 로그인한 계정, 검증된 공식 사건과 주행 중 경기장 표시 여부, 적용된 스키마. 관전 업적에는 베팅이 필요 없다.
- **성공 후 보장**: 최초 완료 날짜, 고유 소유와 진행도는 재실행에 안정적이다. 원본 결과·지갑·장착·다른 계정은 보상 지급으로 바뀌지 않는다.
- **중요한 실패 후 보장**: 원본 쓰기 실패는 활동과 함께 롤백하고 지급 실패는 부분 지급 없이 재처리한다. 만료된 세션과 노출 금지 정보는 실패 응답에도 남기지 않는다.
- **의도적으로 지원하지 않는 사례**: 배포 전 활동 복원, 비로그인 누적, 미출시 상품 지급, 포인트 보상, 관전 중 임의의 새 베팅 규칙.

### 단일 보상 전환 검증

- 09는 FR-3 목록과 실제 110개 ID·조건·보상을 대조한다. 업적별 1종, 중복 없는 칭호 88종과 아바타 22종, 미공개 히든 10종, 공개 카탈로그 아바타 39종과 칭호 94종을 확인한다. 대표 업적과 진행률 분모, 계정별 날짜·잠금·알림도 대조한다.
- 모든 추가 목표의 직전·도달·초과, 승무패 구분, 야유 제외, 관전 중복, 잔액 구제 전후를 검사한다. 단일 보상 실패와 여러 업적 동시 달성 실패 후 재처리, 기존 소유·장착 보존을 구분한다. 격리 PG 17에서 업적과 수집품 DB 검사를 실행하고 전체 검사와 320·390·1440px 브라우저 검증을 재실행한다.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 09 AC-1·2·5~9 | UPDATE | 단위·DB·브라우저 | 복합 보상 잔존·알림 중복·기존 소유 유실 | FR-3 독립 대조와 기존 계정·신규 계정 비교 |
| 01 AC-1~7 FR-3 | ADD | 단위 | 중복 키·누락·서로 다른 업적의 조건 혼동 | 스펙 110행으로 별도 작성한 입력과 예상 키·개수, 12×3과 기존 19개 대조 |
| 02 AC-2·5·8 | ADD | DB 통합 | 보상 일부만 지급, 중복 완료, 순서 역전 | 두 별도 연결에서 같은 활동 처리, 동시 달성한 두 업적 중 두 번째 지급 실패 주입 전후 DB 행·지갑·장착 및 재시도 비교 |
| 03 AC-1~5 | ADD | 단위·DB 통합 | 전액 접수 직후 파산, 0P 포함, 미공개 결과, 추가 베팅 중복 | 수기 정산표 및 입금 없는 패배, 지정한 충돌·순위·영수증과 예상 횟수 |
| 04 AC-6·9 | UPDATE | 통합 | 반응 재전송, 거절·야유 혼입 | 기존 응원 테스트에서 서버 수락·방송·저장 건수를 각각 비교 |
| 08 AC-9 | UPDATE | 단위·DB·브라우저 | 중간 입장·복귀 누락, 중복 인정 및 시간 수집 잔존 | 주행 경계와 탭 가시성 조합별 요청 수·활동 행 수, 스키마 대조 |
| 05 AC-5·7·8 | UPDATE | 단위·DB 통합 | 장착 불가, 업적 구매 허용, 미출시 노출 | 상점 고정 상품, 소유·미소유 별도 계정과 이전 지갑 잔액 |
| 05 AC-7·8 | ADD | API·DB 통합 | 계정 혼선, 응답에 히든 노출, 대표 중복 | 로그인 두 계정과 비로그인 응답·원문, 4계정 중 1명 달성 25%, 저장 순서 |
| 06 AC-1·7·8 | ADD | 단위·브라우저 | 누락된 외형과 잘린 진행 정보 | 22종 아바타·88종 칭호 고정 목록, 화면과 키보드 순서 비교 |
| 07 AC-2·5·8 | ADD | 통합·브라우저 | 알림 중복·소리 설정 무시·다른 계정 표시 | 두 탭의 표시 및 음향 시작 횟수, 수신 확인과 재진입 후 상태 비교 |

### 의도적으로 제외하는 테스트

실서비스 계정, 실제 OAuth 제공자 호출, 배포 전 이력 재현, 물리 엔진 자체 재검증과 음색 선호 자동 판정은 제외한다. 로컬 세션과 알려진 경기·시간표로 업무 경계를 검증한다.

### 검증 실행

- **구현 중**: Node 22와 pnpm 10에서 pnpm install --frozen-lockfile 후 각 태스크의 파일 구조에 명시한 비DB 테스트를 pnpm exec tsx --conditions=react-server --test 뒤에 경로로 지정한다. 02에서 비DB 업적 테스트를 기존 test:wallet 또는 test:race 수집에 연결한다. DB 검사는 별도 pnpm test:achievements:db로 정의한다.
- **태스크 완료 전**: 공통 pnpm typecheck 및 변경 파일 ESLint. 02~05, 07은 격리된 PostgreSQL 17에서 pnpm test:achievements:db를 실행한다. 03은 pnpm build:race 및 test:wallet:db와 test:betting:db, 04는 pnpm test:race, 05~06은 pnpm test:collection:db와 pnpm test:wallet도 실행한다. 테스트별 전용 루프백 DB와 일치하는 URL만 프로세스에 전달한다.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting을 순서대로 실행한다. 전체 업적 전용 테스트와 격리 DB 검사, git diff --check 및 문서 감사 결과를 기록한다.
- **수동/UI 검증**: 06~07에서 320·390·1440px, 터치·키보드, 계정 변경, 화면 복귀, 전체/분류/히든, 빈 상태와 네트워크 오류를 대조한다. 5연승 칭호와 7연승 아바타가 각각 별개 알림으로 표시되는지, 직접 장착 후 프로필과 관중 표시, 대표 3개 저장·교체·해제를 확인한다. 무음과 효과음 0에서 소리 0회, 동작 줄이기에서 움직임 억제, 재접속 후 이미 확인한 알림 0회를 기록한다.
- **전체 테스트 필요 여부**: Yes — 지갑, 정산, 관중, 인증, 공용 외형과 음향이 모두 관련된다.

### 고정 경계와 복구 절차

- 02는 pnpm db:generate 생성물과 SQL을 대조한다. 빈 DB와 직전 버전 DB에 pnpm db:migrate를 두 번 실행하고 이력·기존 행을 비교한다. 별도 DB에서 중간 테이블 이름 충돌을 주입해 실패 후 부분 스키마와 이력이 남지 않음을 확인하고 충돌 제거 후 재실행한다. 기존 활동 소급 지급은 0건이다. 장애 주입 뒤 처리 프로세스를 재시작해 동시 달성 2행·소유 2행·알림 2건을 확인한다.
- 03은 0·0·5P 거절, 0·5·5P 및 전원 동액 인정, 5·5·10P의 10P 우승 거절, 1P 3위 무승부, 4위 원금, 5위 손실, 미정산 유무, 구매·구제·취소, 99/100P 전액, KST 자정과 누락일을 대조한다. 강도 599/600과 횟수 4/5·9/10, 출전 매핑과 파일 분리 전후를 확인한다.
- 04는 응원 9+야유 1로 분위기 메이커 1회, 응원단장 진행 9회다. 3초 경계, 반응 수락 후 결과 처리 경합과 거절·중복을 재현한다.
- 08은 pnpm test:race, 격리된 PostgreSQL 17의 pnpm test:achievements:db와 마이그레이션 전후 기존 활동·보상 보존을 검사한다. 브라우저에서 출발 시 표시, 중간 입장, 연장 중 복귀, 표시 직후 퇴장은 각각 1행이다. 새로고침·두 탭·재전송도 같은 경기라면 합계 1행이다. 계속 숨김·홈·취소·비로그인·결과에서 첫 복귀는 0행이다. 한 탭에서 반복 복귀해도 성공 후 추가 보고가 없고 구간 저장이 사라졌는지 확인한다.
- 05는 타인 ID·중복 대표·미획득·4개 제출과 세션 교체를 거부하고 이전 3개 보존을 확인한다. 미획득 히든 키와 조건을 미인증 HTML·초기 데이터·API·클라이언트 청크에서 찾지 못해야 한다. 소유 획득 뒤 자신에게만 해금한다.
- 테스트 사본과 임시 작업은 외장 SSD에 두고 전용 DB와 서버만 실행한다. 종료·실패 시 생성한 자원만 회수한다. 기존 개발 DB와 공유 .env는 건드리지 않는다.

### 실패 격리와 정보 노출 검증

- 03의 tests/achievements-db.test.ts에서 별도 PostgreSQL 트리거로 활동 INSERT만 실패시킨다. 구매와 정산 각각에 대해 잔액·원장·장착·소유·베팅 상태·예약금·활동을 전후 비교해 전부 원복됐음을 확인한다. 트리거 제거 후 동일 요청과 정산을 두 번 시도해 원본과 활동이 각 1회인지 대조한다.
- 03과 07의 같은 DB 검사에서 계정 A의 지급만 연속 두 번 실패시키고 B도 함께 처리한다. B는 1회 지급, A는 복구 후 1회 지급, 둘 모두 정산 및 지급 원장은 원래 예정 횟수 그대로여야 한다. 07 브라우저 검사에서는 같은 장애 중 재생 프레임이 전진하고 결과와 다음 베팅으로 전환하는지, 다른 계정의 알림과 보관함 갱신이 가능한지 기록한다.
- 05의 tests/achievement-api.test.ts와 06의 브라우저에서 비로그인·미획득·획득 세 상태를 대조한다. 응답·상점·보관함·초기 HTML과 직렬화 데이터·공개 스크립트에서 미획득 히든의 키·이름·조건·보상명·상품 설명·연결 정보·대체 텍스트까지 검사한다. 공개 장착 외형은 불투명 식별자로 표시하고 조건을 유추할 연결 데이터를 보내지 않는다. 획득자 본인만 정상 조건과 보상 매핑을 받는다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
- Tasks: [tasks.md](./tasks.md)
