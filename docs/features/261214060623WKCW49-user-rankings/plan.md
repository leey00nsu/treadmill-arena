# Implementation Plan: user-rankings

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261214060623WKCW49
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-14
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261214060623WKCW49-user-rankings/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 지적 사항 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: ae5fb681af09ba5dcfdd6776502c89f9902bc13338c8909c1850628795e1d8e2
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: c3247de25243e18e0a9da855bd456886b976ae7667c58489a2134ad938abdfe1
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

Next.js App Router와 TypeScript, PostgreSQL 17·Drizzle을 유지한다. 서버에서 집계하고 기존 Better Auth 세션, 픽셀 UI, 공개 외형 정책을 재사용한다. 새 외부 서비스와 인증 수단은 도입하지 않는다.

## 아키텍처

### 01 집계·송출 증거·공개 설정

- 사용자별 기본 공개 플래그와 황금 반응별 nullable 최초 송출 시각을 추가한다. 기존 사용자는 공개, 과거 송출 미확인 값은 NULL로 둔다. 기존 원장·응원·업적의 의미는 유지한다. 필요한 인덱스와 함께 pnpm db:generate로 마이그레이션을 생성한다. 롤백은 신규 코드부터 되돌리고 추가 열은 보존한다.
- 경기 피드에서 실제 황금 응원 chunk가 적어도 한 열린 SSE 스트림의 enqueue에 성공한 직후만 서버 송출로 본다. 즉시 flush와 중계 프레임에 합친 drain을 모두 처리한다. 수신자나 브라우저의 오디오 성공은 판정하지 않는다. 전송 전에 버린 이벤트나 리스너 0명은 제외한다. 비공개 콜백으로 원래 사용자와 요청에만 연결하고, 여러 구독자에게 보낸 한 이벤트는 최초 성공 시각으로 한 번만 조건부 갱신한다. 기록 실패는 동일 시각으로 제한 재시도 후 별도 오류 처리하며 송출·결제·업적을 다시 실행하지 않는다. 증거 없는 건은 집계하지 않는다.
- GET /api/rankings는 인증 없이도 동작하고 세션이 있으면 본인 전용 요약을 함께 준다. category, period, page와 동일 기준 시각을 검증한다. 기본은 적중률·이번 주·1페이지다. 서버가 정한 기준과 기간 시작을 모든 집계에 동일하게 적용한다. 날짜는 한국 시간, 월요일과 1일 0시 포함, 기준 시각까지이며 기간을 넘긴 페이지는 처음부터 다시 조회한다. 한 요청에서 일관된 DB 스냅샷으로 총원·목록·내 기록을 구한다. 현재 공개 여부가 과거 기준 시각보다 우선한다. 같은 기준 시각의 정렬된 참가자·점수·승패 수에서 불투명한 집계 버전을 산출해 후속 페이지에서 대조한다. 늦은 송출 기록이나 공개 변경으로 버전이 다르면 이전 결과에 합치지 않고 갱신 안내와 함께 첫 페이지를 다시 조회한다.
- WON/LOST만 정산 시각 순으로 읽고 동시 정산은 경기 순서로 정렬한다. 승패 10건부터 실제 승률로 비교하고 표시만 프로필과 동일하게 반올림한다. 패배로 구간을 나누어 최장 연승을 계산한다. 업적은 최초 완료 시각, 일반 응원·야유는 수락 시각, 황금 확성기는 확인된 송출 시각 기준이다. 양수 조건은 적중률 제외 세 부문에만 적용한다. 점수만으로 공동 등수를 매기고 동점 내부에는 변하지 않는 서버 키를 사용해 20명씩 자른다.
- 공개 투영은 닉네임·장착 외형·순위·선택 부문 기록과 적중률 승패 수만 허용한다. 세션이 없는 요청과 개인 요약에 공용 캐시를 사용하지 않는다. 공개 제외는 등수 산정 전에 적용한다. 비공개 본인의 기록은 보존하며 현재 비공개인 사람의 가상 순위는 만들지 않는다. 읽기 실패를 빈 순위로 처리하지 않는다.
- /api/profile의 기존 본인 확인, 동일 출처·계정 범위 확인을 적용해 공개 상태를 읽고 별도 명시적 boolean 저장을 제공한다. 닉네임 변경 주기·잔액·관중석·기존 외형에는 영향이 없다. 무효 입력·세션 만료·타 계정 요청은 쓰지 않는다. 응답 유실 시 서버 상태를 재조회한다.

### 02 순위표와 프로필

- 공용 헤더 상점 다음에 랭킹을 연결한다. 기존 블랙 픽셀 토큰과 공용 버튼·탭·장착 외형을 사용한다. 승인 비교안처럼 금·은·동 순번과 내 행 강조, 데스크톱 오른쪽 내 카드와 모바일 표 위 요약을 제공한다. 랭킹과 레이서 도감은 분리한다.
- 부문·기간·페이지 전환, 로딩·오류 재시도·결과 없음, 비로그인·공개 제외·무기록·진입 전 남은 승패·내 순위를 표현한다. 변경 시 이전 응답을 무시하고 계정 변경·페이지 복귀 때 민감한 개인 상태를 비우고 다시 확인한다. 프로필에서 공개 해제와 재공개, 저장 중·실패·재시도를 제공한다. 모바일에서 닉네임과 칭호가 길어도 등수와 기록을 가리지 않는다.

## 파일 구조

- 01: src/shared/db/schema.ts, drizzle/, src/entities/rankings/, src/shared/rankings.ts, src/features/race-lifecycle/{cheers,current.server,stream}.ts, src/app/api/{rankings,profile}/ 및 기존 프로필 저장소. API와 도메인은 하위 레이어 방향으로 의존한다.
- 02: src/app/rankings/page.tsx, src/features/rankings/, src/features/player-profile/, src/features/arena-playback/arena-header.tsx 및 공용 헤더 스타일. UI에서 서버 DB 모듈을 가져오지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001·D002](decisions.md)에서 공개 제외 시점을 포함한 기간별 순위의 일관성과 접수·송출 증거의 분리를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD에 실제 네 부문과 공개 계약, 인증 문서에 공개·개인 응답 구분, 경기 중계 문서에 송출 증거를 반영한다. 기존 설치·환경·온보딩 절차는 바뀌지 않는다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 공용 메뉴와 공개 순위·개인 카드의 상태 |
| api-data-contract | UPDATE | docs:prd/authentication-overview.md | 프로필 공개 설정과 랭킹 필드 허용 목록 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~8, 네 부문·세 기간의 공개 순위와 본인 상태, 기존 경기와 프로필 호환.
- **전제조건**: Node 22·pnpm 10, 격리 PostgreSQL 17, 계정별 시드와 고정된 시간표.
- **성공 후 보장**: 공개 목록·총원·내 카드가 같은 자격과 등수를 사용하고 실제 송출 한 건은 최대 한 번만 집계된다.
- **중요한 실패 후 보장**: 잘못된 쓰기와 실패한 저장은 기존 공개 상태를 변경하지 않는다. 송출 증거 실패가 재차감이나 중복 응원을 만들지 않는다. 계정 간 정보가 섞이지 않는다.
- **의도적으로 지원하지 않는 사례**: 잔액 랭킹, 과거 미확인 송출 추정, 유저별 거래 공개, 과거 시즌 선택, 추가 랭킹 보상.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-2·3·4·6·7 | ADD | DB 통합 | 기간·동점·연승·자격 오류 | tests/rankings-db.test.ts에서 월요일과 월초 경계 전후 1ms, 승패 9·10건 및 0승, 무승부·환불·미정산, 중복 업적, 일반·야유·황금 기록을 직접 넣어 수기 기대표와 비교한다. 21명 이상과 공동 1·1·3 및 20번째 동점을 고정해 두 페이지 합집합과 순위 밖 본인 요약을 검사한다. 1페이지 후 다른 연결에서 기준 이전 송출을 지연 반영해 2페이지 요청의 변경 감지와 새 집계의 전체 합집합을 검증한다. 1/10과 101/1011은 같은 표시라도 전자가 앞서며, 경계 전후 2승씩은 전체 4연승·새 기간 2연승이다. 중간 취소는 제외하고 통산 승패·연승을 기존 전적과 비교한다. |
| 01 AC-1·4·5·8 | ADD | API·DB | 계정 전환과 비공개 유출 | tests/rankings-api.test.ts와 위 DB 테스트에서 응답 키·no-store, 게스트와 두 계정 교차 조회, 미인증·출처·잘못된 범위·비정상 값 거부, 기존 계정 기본 참여, 해제 직후 이전 기준 조회와 재공개 후 총원 및 전적 보존을 확인한다. DB 쓰기 실패는 저장 전 값 유지, 커밋 후 응답 유실은 재조회 시 새 값 확인, 동일 값 재시도는 전적과 닉네임 변경 시각 불변을 검증한다. |
| 01 AC-6 | UPDATE | 통합 | 접수만 한 황금 응원 집계 | tests/race-stream.test.ts 및 tests/race-golden-cheer.test.ts에서 실제 스트림 읽기와 기록 콜백의 순서·횟수를 대조한다. 수신자 0·2명, 지연 전송, 폐기·기록 실패와 재시도, 결제 횟수와 일반 응원 불변을 확인한다. |
| 02 AC-1~8 | NONE | 수동 브라우저 | 순위표와 실제 API 불일치 | 같은 DB에서 Chrome 두 계정과 게스트를 비교한다. 첫 화면과 2페이지, 12조합, 조건 미달·빈 응답·실패·재시도, 탭 전환 중 늦은 응답, 저장 실패와 해제·재공개를 확인한다. |

### 의도적으로 제외하는 테스트

- 집계 SQL을 테스트에서 복제하지 않는다. 외부 Google 로그인 완료와 기존 물리 리플레이 전체를 새 테스트로 재작성하지 않는다. 화면은 기존 브라우저 검증 방식으로 확인하며 새 E2E 의존성을 추가하지 않는다.

### 검증 실행

- **구현 중**: 01은 pnpm db:generate와 SQL 검토, pnpm exec tsx --conditions=react-server --test tests/rankings-api.test.ts tests/profile.test.ts 및 pnpm test:race. 02는 프로필·랭킹 API 검사와 실제 화면 비교.
- **태스크 완료 전**: 각 작업자가 pnpm typecheck, 변경 TS·TSX eslint와 git diff --check를 수행한다. 메인 담당자가 01에서 127.0.0.1 전용 rankings_test_<hex> 격리 DB를 준비해 DATABASE_URL로 pnpm db:migrate 후 RANKINGS_TEST_DATABASE_URL로 pnpm exec tsx --conditions=react-server --test tests/rankings-db.test.ts를 실행한다. 격리 대상 검사를 강제한다. 빈 DB와 기존 데이터 DB에서 적용·재적용하고 의도한 DDL 충돌 실패 시 부분 변경과 이력 부재, 충돌 제거 후 재적용을 검증한다. 02에서 같은 격리 환경의 UI를 확인한다.
- **Feature 완료 전**: workflow.featureChecks의 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting과 문서 검사를 실행한다.
- **수동/UI 검증**: Chrome 320·390·1440px에서 4×3 조합, 긴 이름, 모바일 가로 넘침과 키보드 초점, 프로필 저장 전 실패·서버 성공 뒤 응답 유실과 재조회, 집계 갱신 후 1페이지 복귀, 비로그인 공개 화면, 계정 전환과 오류 복구를 확인한다. 화면 증거를 artifacts/에 보관한다.
- **전체 테스트 필요 여부**: Yes — 공용 헤더·인증·경기 송출·DB 경계에 걸친 변경이다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
