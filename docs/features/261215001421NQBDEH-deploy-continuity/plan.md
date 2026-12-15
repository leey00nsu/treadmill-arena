# Implementation Plan: deploy-continuity

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261215001421NQBDEH
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261215001421NQBDEH-deploy-continuity/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 쓰기 통제와 복원·장애 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: f511ba0438d6daaa50cde5ce2936be0026859de3969e3e5632cb5e64aa0ddcbe
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 8a209dae5e3b0b6f3c54aef452d8c9446f6833a4fbe9a4fb44929bbcb9ccdad3
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 요청 | 기존 Node 게이트웨이, Next.js, SSE, React | 배포 중에도 외부 의존 없는 전환 안내 가능 |
| 권한 | PostgreSQL 17, Drizzle, 공유 볼륨, 감독자 | 실행 소유권과 편성 조건을 분리하고 재시작 시 복구 |
| 운영 | 기존 Coolify Dockerfile, 공개 HTTPS 도메인 | 추가 서버 없이 실제 라우팅 경로 확인 |

## 아키텍처

### 01 공개 조회와 관전

- 미활성 후보와 실제로 서비스한 구 버전을 구별한다. 감독자가 현재 세대와 DB 소유권을 확인해 정상 서비스한 동일 프로세스에만 제한적 전환 모드를 부여한다. 최초 후보·이전 실행 ID 재시작·권한 불명은 닫는다. 활성 버전의 일반 요청 및 준비 검사 실패를 임의로 성공으로 바꾸지 않는다.
- 서비스 중인 구 버전이 SWITCHING 또는 직후 대기에 들어가면 게이트웨이에서 정확한 공개 GET/HEAD 경로만 허용한다. /와 /arena는 외부 자산 없는 픽셀 안내 HTML과 동일 경로 자동 복귀, /api/races/current는 읽기 전용 최신 DB 스냅샷, 정적 해시 자산과 공개 리플레이는 검증된 읽기만 허용한다. 쿠키·인증을 전달하거나 보호 HTML, RSC, 쓰기, 새 개인 SSE를 일반 프록시하지 않는다. 경로 인코딩 우회와 헤더 위조를 거부한다. 전환 응답은 no-store, 유한 시간 제한, 연결 중단 정리. 기존 SSE는 유지하거나 재연결한다.
- 엄격한 /api/runtime/ready는 계속 비활성 503이다. 정상 교체 구간에 둘 다 라우팅에서 빠지지 않도록 Docker 전용 루프백 생존 검사를 분리한다. 활성 준비 또는 검증된 이전 버전의 제한 조회 가능 상태에서만 통과한다. Coolify 설정은 기존 이미지 호환을 확인한 뒤 별도 전환한다. 준비 완료된 신규 버전만 편성 확인을 수행한다.
- 기존 UpdateNotice, readyVersion과 claimReload를 재사용한다. 준비와 현재 버전 일치 후 한 번만 갱신한다. 같은 URL 재진입이 여전히 구 버전일 때 반복 로드를 제한하고 수동 복귀를 남긴다. 청크 누락, 가시성 복귀와 연결 실패에 지수 대기·요청 취소를 적용한다. 인증·결제 요청은 자동 재생하지 않는다.

### 02 공개 확인과 편성

- 추가형 마이그레이션으로 배포 요청별 공개 확인 시작·확인 시각·경고 상태를 기록한다. 활성화와 보류 생성을 같은 런타임 잠금 트랜잭션에서 처리한다. store의 신규 경기 생성 직전에 관리형 실행기는 현재 요청·세대·버전의 확인을 요구한다. 기존 경기 진행·정산·준비 검사는 독립적으로 유지한다. 기존 완료 배포의 이행, 최초 설치, 원복, 재시작과 관리형이 아닌 로컬 실행을 명시적으로 구분한다.
- 새 감독자는 DB 트랜잭션 밖에서 고정된 BETTER_AUTH_URL 공개 경로를 즉시 확인한다. 리디렉션·쿠키 없이 제한 시간과 요청별 난수를 사용한다. 새 버전에서만 얻을 수 있는 난수 응답과 서비스 세대, 실제 홈·경기장 및 current 응답을 대조한다. 구 버전이 DB에서 새 버전을 읽은 응답은 증거가 아니다. 이전 컨테이너가 라우팅 가능한 동안 혼재하므로 기존 소유자의 DB 세션과 파일 잠금 해제를 함께 확인한 뒤 새 검사를 수행한다. Coolify의 신규 준비 검사와 구 버전 종료는 이 확인을 기다리지 않는다.
- 지연 시 제한된 간격으로 무기한 재확인하고 DB 시각 30초부터 요청별 중복을 제한한 운영 경고를 남긴다. DB에서 세대·요청·활성 소유권 재검사 후 일치할 때만 해제한다. 중복 성공·지연 응답은 무효다. 새 경기 생성 시각부터 60초를 계산한다. 다음 배포 경합, 후보 실패, 이전 버전 복귀 때도 단일 소유 및 15초·미정산 조건을 유지한다.

- 활성화 후 공개 확인 대기 상태를 게이트웨이에 반영한다. 확인 완료 전까지 구·신 양쪽 모두 공개 허용 목록과 내부 준비 검사, 공개 확인 전용 응답만 제공한다. 홈과 경기장은 검사 가능한 전환 안내를 반환한다. POST 등 변경 요청과 부작용 있는 GET, Server Actions, 인증 콜백을 상류 전달 전에 거부한다. 수동 전송을 포함한 사용자 쓰기는 확인 완료와 현재 소유권을 검증할 때만 다시 연다. 이미 진행 중인 정산, 경고와 인계 기록은 사용자 쓰기와 구분한다.

### 03 미확정 베팅

- 세션과 x-wallet-scope가 일치하는 사용자 전용 GET /api/bets/receipt에 요청 UUID를 별도 헤더로 보낸다. 기존 pointContext, private no-store와 지갑 잠금으로 본인 영수증만 조회한다. 히스토리 페이지에 의존하지 않는다. 조회 오류·경합은 미확정으로 두고 접수 건의 실제 내역과 잔액을 재조회한다.
- 발송 전에 탭 sessionStorage에 비인증 scope와 원 요청의 최소 필드를 저장한다. 만료·손상·로그아웃·다른 scope는 폐기하고 sessionStorage가 차단되면 Next 라우터 상태를 보존한 history.replaceState의 분리된 필드에 같은 티켓을 기록하고 읽기 검증한다. 동일 탭 새로고침에서 복원하며 URL·로그에 노출하지 않는다. 두 방식 모두 실패하면 복구할 수 없는 새 요청을 발송하지 않고 저장 실패와 재시도 방법을 알린다. 완료 시 두 저장소를 정리한다. 인증 확인 후 새로고침·재연결에도 조회만 자동 수행한다. 미접수 확인과 같은 경기의 마감 전 조건에서만 명시적 재시도를 허용한다. 늦은 원 요청과 겹쳐도 동일 키·내용으로 처리하고 서버 마감·ALL-IN·베팅액 검사를 유지한다. 응답 순서가 뒤집혀도 접수 완료를 되돌리지 않는다.

## 파일 구조

- 01 scripts/runtime/{gateway,supervisor}.ts, Dockerfile, src/app/api/runtime/, src/features/{race-lifecycle,arena-playback}/, 기존 오류 경계 또는 src/app/global-error.tsx, tests/race-deployment.test.ts, tests/race-arena-sync.test.ts
- 02 src/shared/db/schema.ts, drizzle/ 및 메타데이터, scripts/runtime/supervisor.ts, src/features/race-lifecycle/{runtime*,store,main}.ts, src/app/api/runtime/, tests/{race-runtime,runtime-db}.test.ts, scripts/runtime/verify*.mjs
- 03 src/app/api/bets/, src/entities/betting/store.ts, src/features/arena-playback/{use-bets,betting} 및 복원 모듈, tests/{betting,betting-db}.test.ts, scripts/runtime/verify*.mjs

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 공개 조회와 소유권 분리, 편성 허용 및 베팅 복구 기준을 정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 공개 경로 확인과 60초 편성, 전환 중 조회와 베팅 재확인을 PRD와 운영·경기 흐름에 반영한다. 온보딩 진입점은 동일하다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| engineering-agent-policy | UPDATE | docs:agents/constitution.md | 이전 서비스의 공개 조회 허용 범위와 실행 권한 분리 |
| release-deployment | UPDATE | docs:prd/runtime-deployment.md | Coolify 검사 전환 순서, 지연·복구 및 첫 이행 한계 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 정상 롤링 교체, 안내 및 재접속, 확인 대기, 영수증 복구
- **전제조건**: 단일 호스트와 영구 볼륨, 호환 DB, 기존 버전이 경기를 마치도록 유지하는 프록시
- **성공 후 보장**: 공개 확인 이후 단일 60초 창과 요청별 최대 1회 차감
- **중요한 실패 후 보장**: 공개 확인 실패 때 보류와 경고, 소유권 불명 시 쓰기 금지, 미확정 베팅 자동 전송 금지
- **의도적으로 지원하지 않는 사례**: 인프라 전체 장애 시 무중단 보장, 다른 계정의 티켓 재사용

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-1·2 FR-1 | UPDATE | 단위·통합 | 미활성 후보 노출, 구 버전 503과 재로딩 반복 | 게이트웨이 HTTP 상태·본문·상류 요청 수와 SSE 연결 수, 준비 실패, 보호 요청·인코딩 거부 |
| 02 AC-2·3 FR-2 | UPDATE | 단위·DB·Docker | 전환 대기 교착, 조기 편성, 중복 경고 | 공개 응답을 42초 지연한 뒤 DB 29초·30초·42초의 세대, 경고, 경기 수 및 마감 차이, 잘못된 응답과 재시작 |
| 03 AC-4 FR-2 | UPDATE | 단위·DB | 선후 뒤바뀐 응답, 이중 차감 | 접수 전·커밋 후 응답 유실, scope 변경·마감·수동 재시도·ALL-IN에서 네트워크 POST 수와 영수증·원장 SQL 대조 |
| 03 AC-1~4 | ADD | 통합·E2E | 전환 중 신규 접속 오류와 자산 유실 | 두 이미지 및 독립 프록시에서 응답 기록과 브라우저 실제 복귀, 저장 경기와 파일 해시 비교 |

### 장애별 판정

- 01·02 AC-2. 성공과 취소 각각 기존 브라우저의 결과 최초 노출과 전환 안내의 시각, 서버 종료·취소와 인계 시각을 기록해 각각 15초 이상인지 확인한다. 정산을 15초 넘게 지연해 상태·잔여 건수와 인계 금지를 확인한다. 해제 후 재접속 SSE와 새 HTTP의 경기 ID·버전이 같고 탭당 활성 연결 하나, 버전당 자동 갱신 최대 한 번인지 비교한다.
- 02 AC-1·3. 신규 활성 직후 공개 확인을 막고 양쪽에 유효 세션으로 베팅·포인트·응원 요청을 시도한다. 거부 응답과 상류 전달 0회, 독립 SQL로 요청별 영수증·잔액·원장·응원 변경 0건을 대조한다. 확인 뒤 같은 허용 동작이 정상 처리되는지도 검사한다.
- 02 DB 장애 때 소유권 불명 쓰기와 신규 편성을 거부하고 복구 후 기존 경기 ID와 정산 단일성을 확인한다. 공개 통신만 차단하면 내부 준비 성공에도 30초 이후 경고와 편성 보류가 유지돼야 한다. 대기 중 활성 버전 종료로 원복하면 복구 세대의 단일 소유권과 신규 공개 확인을 요구하고 이전 성공 응답을 주입해도 쓰기·편성이 열리지 않아야 한다. 경로 복구 후 한 번만 60초를 연다.
- 03 AC-4. sessionStorage 예외를 주입하고 응답 유실 뒤 같은 탭을 새로고침해 원 요청 조회와 POST 증가 0회를 확인한다. 두 저장 경로가 모두 차단되면 요청 0회와 사용자 안내를 확인한다.

### 의도적으로 제외하는 테스트

- 외부 OAuth 재인증, 실제 운영 포인트 조작, 프록시 제품 자체의 단위 시험은 제외한다.

### 검증 실행

- **구현 중**: 01 pnpm test:race, 02 pnpm test:race와 별도 PostgreSQL 17 runtime_test_<hex>에서 DATABASE_URL과 RUNTIME_TEST_DATABASE_URL 일치 후 pnpm db:migrate 및 pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts. 03 pnpm test:betting과 독립 betting_test_<hex>에서 DATABASE_URL과 BETTING_TEST_DATABASE_URL 설정, 마이그레이션 후 pnpm test:betting:db. 모두 루프백 임시 DB에 한정한다.
- **태스크 완료 전**: 각 범위 lint·typecheck·git diff --check. 02·03은 서로 다른 SOURCE_COMMIT으로 Docker 이미지 두 개를 만들고 RUNTIME_TEST_IMAGE_A/B를 지정하여 node scripts/runtime/verify.mjs 실행. 전용 테스트 네트워크에서 외부 경로를 모사한다. 마이그레이션 실패 후 이력·부분 적용·재시도, 후보 종료와 원복, 동일 버전 재배포와 기존 정산·취소를 검사한다.
- **Feature 완료 전**: 설정된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting. 격리 DB와 Docker는 별도 통합 검증으로 결과를 보존한다.
- **수동/UI 검증**: 브라우저에서 새 문서·기존 탭·숨김 복귀·강제 재연결·청크 누락과 세션 변경, 저장소 차단, 미확정 접수의 버튼 상태 및 실제 요청 수를 확인한다. 원격 배포는 병합 이후 분리한다.
- **전체 테스트 필요 여부**: Yes — 웹·실행기·DB를 함께 변경하므로 빌드 포함 전체 검사 필요.

측정은 주 에이전트가 01 구현 전 기준선 721faf2와 03 완료 후 동일 Docker 호스트·같은 PG17 초기 데이터·예열 1회·캐시 없이 경로별 1초 간격 GET /, /arena, /api/races/current (각 4.5초 제한), SSE 한 연결로 각각 정상 교체 3회 수행한다. 결과 진입부터 새 버전 첫 경기 개시 후 15초까지 측정한다. 프록시가 구 버전으로 5초 더 전달하는 구간을 고정하고 전환 중 양쪽 전달을 포함한다. 5xx·빈 응답·시간 초과 건수와 전체 표본, 각 회차 전환 시간 범위, 신규 베팅 창 길이, 경고 횟수를 기록한다. 실패 0건과 60초를 목표로 하고 무한 정지·중복 개시·안내 반복을 허용하지 않는다. 첫 혼합 버전 교체와 실제 Coolify 결과는 따로 기록한다. 비밀 없는 로그와 재현 절차를 artifacts/performance/에 보관하고 D001에서 전후 차이와 한계, 변동을 설명한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
