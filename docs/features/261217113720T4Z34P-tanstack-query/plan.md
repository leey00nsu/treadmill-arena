# Implementation Plan: tanstack-query

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261217113720T4Z34P
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-17
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261217113720T4Z34P-tanstack-query/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 필수 재검증과 연속 클릭 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 4df8866122f59fbaec9a5045957357086c9ceec290ea9e094a221c2441586508
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: ec314217fccbc6d4f1179e2d343d4c0fb244b0dc5bed47bff55488f5176daa7e
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
|---|---|---|
| 클라이언트 | @tanstack/react-query v5와 기존 fetch | React 버전과 맞는 릴리스를 pnpm으로 잠그고 HTTP 의미와 기존 검증기를 보존한다. |
| 서버 | 현행 Next.js App Router, Better Auth, PostgreSQL | API·DB·쿠키·서버 렌더링 변경 없이 수행한다. |
| 검증 | 기존 tsx/node:test, 로컬 Playwright와 폐기용 PG17 | 서버에서 결정하는 거래 결과와 사용자에게 보이는 전환을 교차 확인한다. |

## 아키텍처

1. src/app/layout.tsx의 서버 레이아웃 안에 작은 client provider를 두어 LocalDevEntry, AchievementNotifications, PublicShell과 페이지가 같은 브라우저 QueryClient를 사용한다. 브라우저 탐색 동안 유지하며 SSR에서는 요청 간 전역 인스턴스를 공유하지 않는다. shared에는 범용 실행·키·세대 관리만 둔다. React 밖의 controller에는 클라이언트나 어댑터를 주입하고 테스트 단독 호출도 실제 전용 클라이언트로 격리한다. React Query Devtools, 영속 캐시, 서버 prefetch는 추가하지 않는다.
2. 조회는 useQuery 또는 fetchQuery로, 변경은 useMutation 또는 동일 client의 mutation 실행 경로로 이전한다. 단순 fetch 래핑으로 끝내지 않는다. 기존 상태 기계는 화면, pending ticket, 서버 시각, 순서 판정만 소유하고 동일 원격 데이터에 두 개의 갱신 루프를 두지 않는다. JSON 본문 파싱 및 상태별 분기는 각 도메인에 둔다. 원시 Response를 여러 호출자가 소비하지 않도록 파싱한 결과만 공유한다.
3. 키에는 영역, 세션 세대, 확인된 scope 또는 미확인·guest 구분, 엔드포인트와 실제 응답을 결정하는 커서·필터·기간·레이스·권한을 포함한다. 동일 URL이라도 scope 헤더와 응답 계약이 다르면 분리한다. 미확인 세션 부트스트랩은 매 검증마다 서버를 확인하고 동일 세대의 진행 중 요청만 공유한다. 개인 조회는 기본 staleTime 0, 짧은 gcTime과 명시적 무효화로 운영한다. 민감 응답·실패는 즉시 제거하거나 비활성화하며 비밀·검색 자유문·토큰은 키, 로그, 영구 저장소에 넣지 않는다.
4. watchSession의 포커스·페이지 복귀·BroadcastChannel·세션 만료·로그아웃·관리자 권한 회수·개발 로그인/초기화에서 개인 표시를 먼저 숨기고 관련 요청을 취소·폐기한다. 세대 변경 전의 늦은 성공·오류·mutation callback을 무시한다. 401, SESSION_CHANGED 및 관리자 404는 기존 접근 해제 경로로 보낸다. 숨김·배포 대기·복귀 시 기존 신뢰 경계를 보존한다. 중복 이벤트는 동일 검증 주기에 합친다. 개별 관찰자 취소는 다른 관찰자의 공유 요청을 끊지 않으며 마지막 소비자 해제 시 취소한다. 전송 timeout, credentials, redirect, no-store, X-Wallet-Scope와 CSRF를 유지한다.
5. 기본 자동 retry, focus/reconnect refetch, 오프라인 mutation 대기 후 재생을 끈다. 네트워크 단절은 기존 오류 처리로 돌리고 명시적 복구만 허용한다. 변경 전 시작된 조회가 결과를 덮지 않게 취소·순서 검사를 적용한다. 출석·구매·베팅·정산·확성기·광고·관리자 조정은 해당 계정의 지갑·베팅·보유량과 관련 내역을, 장착·닉네임·공개 설정·업적은 프로필·보관함·랭킹 등 영향받는 키만 갱신한다. 현재 탭과 기존 탭 간 통지를 보존하며 휴면 화면을 일괄 재조회하지 않는다. claim/ack와 결제 확인 직후 쿠키 재검증은 이전 진행 요청과 합치지 않는다.
6. 계정 화면에는 /api/profile, /shop/account, /api/wallet, /api/bets, /api/collection, /api/achievements, /api/rankings 및 하위 작업을 포함한다. 프로필 병렬 로딩과 이력 커서, 내 순위 이동, 알림 lease·ack, 잔액 확정 뒤 미리보기 제거를 보존한다. 거래 경로가 GET처럼 보여도 서버에 부작용이 있으면 자동 반복하지 않는다.
7. useBets는 한 개의 예약 주체로 관리한다. 로그인·표시·활성 경기·조회 가능 상태에서 일반 BETTING은 5초, 게임 시각 기준 잔여 10초 이하 또는 pending·unknown은 2초다. 확인 간격은 벽시계로 두고 serverTimeAt과 raceDelay로 10초 경계를 먼저 깨운다. 경계 직전 요청과 중복하지 않으며 마지막 조회 후 2초가 이미 지났다면 즉시 확인한다. 게임 시계 정지·가속·점프, 단계·탭·세션 변경 시 재평가한다. 미정산/미확정만 마감 후 계속하고 영수증 확인은 별도 키·2초 주기로 지갑 조회와 독립 실행한다. 느린 응답 중 중첩하지 않고 후속 필수 갱신은 놓치지 않는다. 마감과 중복 판정은 서버 권한이다.
8. 경기장 일반 응원·야유, 황금 확성기, 전광판 공개/개인/주문, 관중 호버, 관전 기록을 포함한다. 미확정 황금 확성기 6초 확인과 기존 수동 재시도 키, 전광판 검토 횟수·주문 영수증·취소, 경기별 관전 중복 방지를 유지한다. /api/races/current의 연결 복구 및 동기화와 /api/runtime/ready, EventSource, 청크 복구, 자산·바이너리, Better Auth SDK는 전용 경로로 남긴다. SSE가 authoritative인 경기 진행·배당·타임라인은 캐시로 대체하지 않는다.
9. /api/admin/*와 /dev/tools는 각각 별도 키와 권한을 사용하며 로컬 도구 import는 기존 배포 제외 경계를 지킨다. 관리자 필터와 날짜·페이지, 운영 로그 갱신, 로컬 진단과 시계 변경 후 갱신, 중복 요청 ID, 401/404를 보존한다. 서버·DB·배포 설정에는 변경이 없다.

### 추가 범위 · 선언적 구독과 데이터 수명

10. 06에서 일반 페이지의 프로필·보관함·업적·지갑과 베팅 이력·랭킹 데이터는 useQuery와 queryOptions로, 해당 변경은 useMutation으로 이전한다. 로컬 상태는 필터·미리보기·입력·복구 티켓만 소유한다. queryFn은 실제 전송과 응답 검증을 호출한다. 기존 readQuery를 같은 키 queryFn 안에서 호출하거나 이중 mutation을 만들지 않는다. 검증 전에는 enabled와 렌더링 조건을 모두 제한하며 재검증 도중·실패 시 이전 사용자 정보를 숨긴다. 세대가 바뀐 뒤 이전 콜백과 지연된 성공·오류를 폐기한다. 세션 부트스트랩, 거래 복구와 전용 실시간 로직은 기존 경계를 지킨다. 06은 즉시 만료 정책으로도 독립 동작해야 한다.
11. 07에서만 재사용 정책을 활성화한다. 확인된 세션·용도·기간·페이지·스냅샷을 구분한다. 프로필 표시·소유·장착은 60초, 업적·이력·랭킹 30초, 미사용 시 5분 이내 제거. 인증·권한·잔액·현재 베팅·영수증·로그·도구 상태는 staleTime 0과 필수 새 조회를 유지한다. 0초라도 과거 값을 먼저 표시하지 않는다. 보관함 등 혼합 응답은 안전한 부분만 재사용하고 최신 포인트를 별도 확인하거나 분리가 어려우면 통째로 새로 읽는다. 관리자 조회는 서버 권한 판정이 분리된 경우만 회원 5초·통계 15초, 결합 시 현행 새 확인을 유지한다. 서버 API를 추가하지 않는다.
12. 거래 확정 시 선행 조회의 덮어쓰기를 막고 완전한 응답만 setQueryData한다. 부분 응답·다른 탭 통지·보상·정산은 관련 키를 무효화한다. 비활성 키도 표시 전 확인하며 영향 없는 키는 유지한다. TTL은 주기 호출이 아니다. 기간 경계·시계 이동·배속·정지·계정 교체·복귀를 반영한다. SSE 및 거래 확인 횟수를 늘리지 않는다. 로그인·권한·확인 범위를 완화하지 않는다.

## 파일 구조

| 순서 | 변경 범위 |
|---|---|
| 01 | package.json, pnpm-lock.yaml, src/app/layout.tsx 및 provider, src/shared/lib/query/, src/features/sign-in/session-events.ts, tests/race-query-client.test.ts |
| 02 | src/features/{sign-in,player-profile,point-wallet,collection,achievements,rankings}, 공유 조회 정의와 관련 기존 검사 |
| 03 | src/features/arena-playback/use-bets.ts 및 티켓·스케줄러, 지갑 조회 어댑터, tests/race-query-betting.test.ts |
| 04 | src/features/arena-playback/{cheers,use-golden,audience-titles,view-reporter}와 연결부, src/features/live-marquee 및 관련 기존 검사 |
| 05 | src/features/admin, src/features/local-dev-tools, 관련 기존 테스트와 전체 브라우저 호출 목록 대조 |
| 06 | src/features/{player-profile,collection,point-wallet,rankings,achievements,sign-in}, 관련 요청 정의·공용 세션 어댑터와 기존 검사 |
| 07 | src/shared/lib/query, 조회 정의 및 변경 통지, 관리자·로컬 시계 경계, tests/race-query-client.test.ts |
| 08 | 위 경로의 재방문·회귀 검증과 확인된 결함 보완, 주 에이전트의 추가 성능 근거 |

각 단계의 공용 문서는 tasks.md의 Docs 대상에 한정한다. 구현 전후 측정과 증거 저장은 주 에이전트가 수행한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D002에서 캐시의 재사용 조건을 구분한다. D001에서 세션별 캐시 수명과 데이터 소유권, 거래 재시도 및 시간 경계를 문서화한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD에 클라이언트 조회 정책 및 5초·2초 기준을, 인증·경기 실행 개요에 세션 검증과 복구를, 로컬 도구 문서에 계정·시계 변경 효과를 기록한다. 설치 및 README 변경은 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/race-lifecycle-overview.md, docs:prd/local-dev-tools.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~6 동일 요청 공유, 거래 안전성, 일반 화면과 경기·관리자·로컬 도구의 요청 전환.
- **전제조건**: 실제 세션 확인, 정상 시계 동기화, 격리한 로컬 DB와 테스트 계정. 네트워크 오류·지연은 명시적으로 주입한다.
- **성공 후 보장**: 최신 잔액·내역, 중복 요청 제거, 시계 기준 경계와 기존 화면·권한·복구 유지.
- **중요한 실패 후 보장**: 다른 계정 데이터 표시 0건, 자동 중복 변경 0건, 불확실한 결제는 확인 상태 유지, 조회 실패 시 재시도 가능.
- **의도적으로 지원하지 않는 사례**: 오프라인 주문 예약, 탭 간 개인 캐시 복제, 기존 전용 전송 경로 교체.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 01 | ADD | 단위·통합 | 공유 요청 중 한 화면이 닫히거나 계정이 바뀌어 다른 화면이 실패 | tests/race-query-client.test.ts에서 지연 응답 및 실제 QueryClient, 호출 횟수·취소·늦은 결과·오프라인 쓰기 재실행 0 |
| AC-1·3 02 | UPDATE | 통합 | 세션 확인 누락, 이력·장착·알림 오류 | 기존 profile·wallet·collection·achievement-notifications·rankings 관련 검사에서 공개 응답과 커서·권한 기준 유지 |
| AC-2 03 | ADD | 단위·통합 | 경계 누락과 중복 차감 | tests/race-query-betting.test.ts에서 가짜 시계 10초 전후·정지·배속·점프·pending·unknown·마감 및 모의 전송 횟수와 티켓 대조 |
| AC-2·3 03~05 | UPDATE | 통합 | 영수증·반응·광고·관리자 및 도구의 기존 회귀 | 기존 betting, race-*, marquee-shop, admin 관련 검사에서 서버 판정·키·상태와 화면 효과 유지 |
| AC-1~3 전체 | NONE | 비테스트 | 설정과 실제 호출 불일치 | 임시 브라우저 측정과 수동 확인, 아래 기록 |
| AC-4 06 | UPDATE | 통합 | 선언적 전환 후 세션·변경·필터 회귀 | 기존 profile, collection, wallet, rankings, achievement-notifications 중 인터페이스 변경 대상만 수정하고 오류 재시도와 늦은 응답을 브라우저로 확인 |
| AC-5 07 | UPDATE | 단위·통합 | 만료·기간·권한 혼합 및 휴면 캐시 누락 | tests/race-query-client.test.ts에 실제 제품 키·정책으로 동일/만료·계정·기간 분리·무효화·거래 후 갱신과 시간 이동을 검사 |
| AC-6 08 | NONE | 비테스트 | 재방문·세션·거래 회귀 | 기존 전체 검사와 격리 브라우저·SQL 실측, 새 영구 테스트 파일 없음 |

- 01~02 AC-1 · 위 ADD에서 동일 키 동시 2회는 전송 1회, 커서·기간·레이스·권한·세대 중 한 가지만 바꾼 쌍은 각각 2회와 다른 표식의 응답을 확인한다. 화면에서는 A 잔액과 닉네임 표시 후 확인을 지연하고 로그아웃·만료·B 교체 시 확인 전 A 표식 0개, 확인 후 B만 노출됨을 확인한다. 오래된 A 조회 및 변경 성공·실패를 뒤늦게 풀어도 동일해야 한다.
- 03 AC-2 · 첫 베팅을 서버에 전달한 뒤 응답을 유실시키고 영수증 응답을 6초 이상 보류한다. 미확정 화면에서 지갑 갱신 시각을 따로 관측해 최소 두 주기의 진행과 마감 뒤 확인 지속을 검증한다. 확정 전 성공 안내가 없고 영수증 복구 뒤 해당 계정과 라운드의 원장 차감 1건·베팅 1건을 SQL로 확인한다. 거절 후 정상 복구도 확인하고 이전 잔액 응답을 마지막에 도착시켜 잔액이 되돌아가지 않는지 본다.

### 의도적으로 제외하는 테스트

- 라이브 OAuth, 외부 유료 검토, 운영 DB 쓰기와 패키지 내부 구현 검사는 제외한다. 기존 검사는 인터페이스가 달라진 곳만 수정하고 검증 강도를 낮추지 않는다. 추가 영구 검사는 위 두 파일만 허용하며 기존 test:race 실행 범위에 포함한다.

### 검증 실행

- **구현 중**: 01 pnpm test:auth 및 새 client 검사, 02 pnpm test:auth·test:wallet과 알림 검사, 03 pnpm test:betting과 새 betting 검사, 04 응원·황금·관전·전광판 검사, 05 관리자·로컬 도구 검사. 개별 검사는 pnpm exec tsx --test tests/<대상>.test.ts, 서버 전용 모듈은 --conditions=react-server로 분리한다.
- **태스크 완료 전**: 각 단계 pnpm typecheck, 변경 파일 ESLint, git diff --check, 위 집중 검사와 해당 시나리오의 동작 확인. 실패 시 원인을 수정하고 재검사한다.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting. 빌드는 localhost의 사용 불가 DB 주소로 실행한다. 직접 fetch 잔여 목록과 공용 문서 감사를 확인한다.
- **수동/UI 검증**: 격리 PG17에서 dev:tools로 사용자 A와 B, 관리자 및 게스트 전환. 01 지연 중 취소·두 소비자, 02 출석·구매·장착·페이지 이동·랭킹 필터와 계정 전환, 03 두 탭·응답 유실 후 영수증 확인과 정산·마감, 04 일반·황금 반응·관전·광고 주문과 취소(검토 대역), 05 관리자 404·포인트·로그·시계·재접속 및 배포 빌드의 도구 비노출. 네트워크와 화면, 거래별 원장 수를 대조한다.
- **전체 테스트 필요 여부**: Yes — 루트 공급자와 공용 인증·결제 흐름이 모든 화면에 영향을 준다.

#### 성능 측정 절차

주 에이전트가 01 시작 전 e2b9d3677fb2f1f9a92f9ace4c22fd7097e4d27b의 제품 코드와 05 완료 후 코드를 같은 작업 디렉터리에서 측정한다. pnpm install --frozen-lockfile, 동일한 루프백 전용 PostgreSQL 17·기본 레이서·일반 사용자 한 명·거래 없는 초기 상태, 같은 장비·브라우저·네트워크를 사용한다. PORT=3502 pnpm dev:tools와 node <임시경로>/measure.cjs를 실행한다. 시각, SHA·diff 해시, OS·CPU·RAM, Node·pnpm·브라우저·라이브러리 버전, 실행 옵션과 재현 단계는 원본과 함께 보관한다.

- 워밍업 1회 뒤 매회 새 브라우저 컨텍스트에 같은 세션을 주입한다. 1440×960, 캐시 초기 상태로 5회씩 /me → /shop → /rankings → /me를 같은 방법으로 방문해 각 화면 데이터 표시와 2초 관찰을 기록한다. 같은 세션·경로·조건의 GET 중 진행이 겹치는 중복 수를 센다. 정상 화면에서 중복이 없으면 0을 그대로 보고하고, 두 소비자 지연 모의 실험은 별도로 기록한다.
- 매회 깨끗한 BETTING 시작에 맞춰 1배속으로 로그인 상태의 보이는 /arena에서 60초 전체를 3회 관찰한다. 시작·마감·정산·사용자 동작을 분리하고 처음 50초와 마지막 10초의 /api/bets 정기 조회를 구분한다. 게임 경계 기준 시간표와 실제 요청 타임스탬프를 기록한다. 요청 처리 시간은 주기에 추가될 수 있다. 보조 모의 응답으로 경계·유실을 검증하되 실측과 합산하지 않는다.
- 브라우저 네트워크 이벤트에서 JSON 경로별 요청·오류·중단 횟수와 전송 바이트, 데이터 표시까지 ms를 수집한다. 컨텍스트별 총합, 중앙값·최소·최대와 원시 표본, 전후 절대·상대 차이를 기록한다. pnpm build 후 사용자 경로의 초기 JS gzip 바이트도 동일한 산출 방식으로 분리 보고한다. 개발 서버 수치를 운영 지연으로 일반화하지 않는다.
- 목표는 동시 중복 0건과 평상시 정기 조회 감소다. 개인 데이터 유출·필수 갱신 누락·중복 거래·추가 SSE는 0건이어야 한다. 전송량·표시 시간·번들 증가는 수치와 원인을 공개하고 회귀를 점검한다. 실패와 재시도도 보존하며 비교 불가 항목은 이유와 함께 N/A로 둔다. 비밀·원문·개인 식별자는 제거한다. artifacts/performance/에 측정 스크립트·설정·표본을 저장하고 D001의 Performance Evidence와 비교 HTML을 갱신한다.

- AC-3 전후 동등성 · 일반 순회·경기 대기에 더해 동일 초기 포인트의 별도 계정으로 상점 1건 구매, 베팅 1건 응답 유실·영수증 복구, 오프라인 후 재접속 1회를 같은 순서로 수행한다. EventSource 생성 및 네트워크 연결 시도와 최대 동시 연결, 동작별 POST 횟수(확인·변경 구분), SQL 원장 반영 수를 각각 기록한다. 거래 없는 표본과 합산하지 않는다. 전후 각 1회 기능 비교로 통계적 성능 주장을 하지 않는다.

#### 추가 검증과 성능 측정

- 06은 타입·변경 ESLint·인증·지갑·랭킹·상점·업적 검사, UI에서 계정 변경·오류 후 재시도·구매·장착·닉네임·공개 설정 및 이력 이동. 07은 타입·변경 ESLint·race-query-client와 관리자·시계 관련 검사, 실제 계정 A/B와 다른 탭·로그아웃·시계 이동·관리자 회수 및 변경 전 느린 응답 확인. 08은 06~07 통합 경로와 베팅·구매 유실 및 원장, SSE·전용 경로 유지 여부를 확인한다. 주 에이전트는 위 전체 검사를 수행한다.
- 기존 D001을 보존한다. 06 직전 제품 564af2a 및 08 후 동일 로컬 환경에서 로그인 일반 계정 하나를 사용한다. 새 컨텍스트에서 1회 예열 후 5회씩 같은 탭의 Next 링크와 기간 버튼으로 프로필 → 상점 → 랭킹 주간 → 월간 → 주간 → 상점 → 프로필을 순회한다. 각 단계의 인증된 표시 요소와 기간 선택을 확인하고 안정화 대기한다. 문서 전환 여부, 단계별 메서드·경로·시각·응답 상태·취소·본문 바이트, 재방문 표시 ms, SSE와 변경 수를 기록한다. 시간 초과·실패도 별도 기록한다. 만료 전 주간 재선택 GET 0건, 일반 조회 감소, 필수 갱신·세션 누출·거래 중복 회귀 0이 목표다. 유효 시간 경과·구매·로그아웃을 별도 비교한다. 실제 게임 대기 주기 수치는 기존 D001과 합치지 않는다.
- 기존 환경·통계 절차에 맞춰 artifacts/performance 아래 새 스크립트와 식별자 없는 표본을 보존하고 D002와 HTML에서 비교한다.

- 06과 08에서 구매 응답을 지연시켜 같은 확정 버튼을 연속 클릭한다. 네트워크 POST 1건과 SQL 차감 1건을 대조하고 별도 거절 시 차감 0건 및 버튼 복구를 확인한다.
- 07과 08에서는 매 프로필 진입마다 /api/profile 세션과 /api/wallet 잔액 및 /api/bets 현재 상태를, 매 상점 진입마다 /api/profile과 최신 잔액을 포함하는 /api/collection 또는 독립 지갑 응답을 새로 확인한다. 랭킹 진입은 /api/profile, 기간 재선택 시 /shop/account 재검증을 보존한다. 재사용 목표 0건은 주간 /api/rankings에만 해당한다. 각 필수 응답을 지연하고 이전 세션·잔액·베팅 표식 노출 0 및 거래 불가를 확인한 뒤 새 응답이 표시되는지 검사한다. 관리자에게도 권한 응답을 지연하고 404로 교체해 같은 기준을 확인한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
