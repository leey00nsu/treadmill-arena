# Implementation Plan: account-audience-seat

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261215062758NR2WA9
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261215062758NR2WA9-account-audience-seat/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 세션 전환·호환·대기 순서 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 5a10e95c3938c56e7315efe27ff2c335eb945a29504de8f199a7d57175e78e06
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 138345126ed56d43a2d33d43cbea1a5e5927632ef8f37502f3554a0a0c49f3e0
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 서버 | Next.js Node SSE, TypeScript, 기존 Better Auth 확인과 프로필 일괄 조회 | 실제 구독은 유지하고 현 웹 프로세스에서 계정별 관중을 공유한다 |
| 화면 | 기존 React 관중 저장소와 Three.js 좌석 배정 | 임시 공개 키 하나로 외형·내 자리·응원 위치를 유지한다 |
| 저장 | 수명 제한 메모리와 기존 PostgreSQL 관전·응원 검증 | 영구 식별자, 테이블, 외부 캐시와 패키지 추가가 없다 |

## 아키텍처

1. AC-1·2·5. 구독마다 난수 proof, listener, 현재 인증 세대와 세션, 경기장 관전 시작 시각을 보유한다. 별도 관중 명단은 무작위 공개 키, 입장 순번, 공개 외형과 연결 참조를 갖는다. 서버 안에서만 확인된 userId로 기존 관중을 찾는다. 게스트는 연결별로 생성한다. HTTP HEAD·현재 조회·배포 대기는 등록하지 않는다.
2. AC-1·5·6. 첫 race와 다른 관중의 명단, metrics 전달은 인증에 막히지 않는다. 확인 중인 본인은 공개 명단에 없고 임시 게스트를 만들지 않는다. 개인 증표는 관전 직후 퇴장 유예에 쓸 수 있도록 즉시 전달한다. 명시적 비로그인과 인증 장애를 구분한다. 장애는 기존 간격으로 재확인하며 계정 및 세션 검증 성공 후에만 결합한다. 동일 계정의 동시 성공은 최종 적용 직전 활성 구독과 세대를 확인해 한 번만 등록한다. 순번은 최초 공개 입장 때 정한다.
3. AC-2·4·5. 연결 종료·취소·오류·세션 상실은 해당 참조만 제거한다. 유효 세션이 남으면 좌석과 외형·공개 키·순번은 유지한다. 일괄 확인은 같은 계정의 유효 연결 교체로 잘못된 퇴장과 재입장이 발생하지 않게 반영한다. 로그아웃·계정 전환 시 이전 세션 증표로 발신하지 못한다. 기존 인증 유효 기한을 늘리지 않는다. 마지막 참조가 사라지면 퇴장 한 번, 색인 및 외형 정리, 재입장 시 새 키로 처리한다. 닉네임은 살아 있는 유효 세션으로 조회하고 응답 직전 대상과 권한을 재확인한다.
4. AC-1·3. metrics.viewerCount는 대기자 포함 공개 명단 크기다. 연결 수가 그대로여도 입장·퇴장에 따라 변경한다. 관리자 overview의 viewerCount는 실제 구독 수, seatCount는 공개 명단과 46석 중 작은 값이다. 내부 필드나 연결 식별자는 응답에 추가하지 않는다. 베팅 참여자와 기존 연결 종료·배압 처리는 보존한다.
5. AC-3·5. 개인 키가 아직 없을 때도 빈 명단·순번 0과 다른 관중의 스냅샷을 수용한다. 개인 키 확정·해제는 해당 연결만 받는 상태 갱신과 일관된 전체 명단으로 처리한다. 개인 상태를 공유 변경 로그에 넣지 않는다. 본인 미확정 상태에서 ‘나’ 표시나 마지막 좌석 대체가 없어야 한다. 본인 확정 시 각 창에서 같은 공개 키를 사용하고 만석에서도 한 번만 표시한다. 스냅샷과 증분 사이 순서, 변경 누락 시 재동기화, 이전 구독의 늦은 이벤트 폐기를 검증한다. 첫 race와 기존 빌드 검증을 유지한다. 미확정 개인 증표와 확인된 타인 명단은 구버전이 무시할 별도 SSE 이벤트로 보낸다. 기존 audience-self는 본인 확정 시 유효한 키와 함께 1회 보내고 즉시 전체 audience를 이어 보낸다. 기존 클라이언트가 본인 없는 일반 명단을 먼저 받지 않게 한다. 기존 세션 상실로 본인이 바뀌면 해당 구독을 안전하게 재수립하거나 전용 개인 전환 이벤트를 사용한다.
6. AC-4·6. 응원·야유·황금은 발신 연결의 proof와 같은 세션 및 경기장 조건으로 승인하고 공유 키로 한 번만 송출한다. 이름표와 닉네임 조회, 관전 종료 뒤 4초 유예, 홈 관전 제외, 계정별 쿨타임·주문 멱등성·관전 중복 방지를 유지한다. 같은 세션의 여러 탭을 서로 다른 계정으로 취급하지 않는다. 실패 시 개인 권한을 낮추고 영상은 유지한다. 배포 원복 시 기존 구독 정리와 재연결 외 DB 복원은 필요 없다.

## 파일 구조

- T01. src/features/race-lifecycle/{audience,stream,current.server,cheers}.ts, src/shared/audience.ts, src/app/api/races/events/observer.ts, src/app/api/admin/handler.ts와 관련 타입에서 서버 명단·세션·지표·개인 이벤트를 처리한다. tests/race-stream.test.ts와 tests/race-achievement-view.test.ts에 서버 사례를 반영한다.
- T02. src/features/arena-playback/{audience,controller,view-reporter}.ts 및 개인 키를 읽는 관련 표시·발신부에서 대기·확정·재연결을 처리한다. tests/race-{audience,landing}.test.ts와 필요한 기존 검증 호출부, scripts/runtime/verify*.mjs의 동일 계정 탭 기대값 및 첫 키 대기를 맞춘다. 공유 문서에는 두 작업에서 실제 적용된 규칙만 남긴다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에서 공유 좌석과 개인 증표 분리, 인증 대기 중 명단 일관성을 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 창별 관전·관중 전제, 중계 문서의 첫 개인 키와 인증·좌석 규칙, 배포 복귀 검사에서 동일 계정의 명단·연결 수 판정을 갱신한다. 설치·진입 절차에는 불일치가 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

공개 SSE와 배포 검증 변경은 위 대상에 포함한다. 관리자 연결과 좌석을 이미 구분한 인증 설명, 디자인 시스템, 권한 정책, DB 및 나머지 상위 문서에는 추가 변경 사항이 없다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 여러 창·기기·세션, 인증 지연과 재시도, 마지막 연결 종료, 만석과 대기 순서, 배포 복귀.
- **전제조건**: 한 웹 프로세스에서 홈과 경기장이 공개 중계를 독립적으로 구독한다.
- **성공 후 보장**: AC-1~4의 인원·좌석·본인 표시와 반응, 관리자 연결 수가 동시에 일치한다.
- **중요한 실패 후 보장**: AC-5·6의 미확정·만료·닫힌 연결은 기존 권한을 갖지 않는다. 인증 장애나 늦은 결과가 다른 유효 좌석이나 영상에 영향을 주지 않는다.
- **의도적으로 지원하지 않는 사례**: 프로세스 간 합산, 게스트 식별, 연결 공백 이후 같은 순번 보장.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| T01 AC-1·2·5 | UPDATE | SSE 통합 | 인증 전 유령 좌석, 접속 역전과 첫 탭 퇴장으로 자리 소실 | race-stream에서 직접 파싱한 각 구독의 명단·이벤트·지표와 독립 입퇴장 시나리오 비교 |
| T01 AC-4·6 | UPDATE | 단위·통합 | 같은 계정 다른 세션 증표 도용, 홈 업적, 종료 후 발신 | race-achievement-view와 race-stream에서 토큰·창·시각별 허용표, 공개 필드와 계정별 반응 횟수 |
| T02 AC-3·4·5 | UPDATE | 화면 저장소·중계 통합 | 본인 누락·재접속 루프·만석 밀어내기 | race-audience 및 race-landing에서 명시한 46개 좌석과 신규 대기자, 독립 탭별 본인 표시 및 명단 복원 |
| T02 AC-1~6 | UPDATE | 기존 통합·배포 검사 | 같은 계정의 여러 창을 다른 사람으로 간주, 첫 미확정 키 오용 | verify 계열 스크립트와 기존 betting-db·achievements-db 테스트에서 실제 로그인 조합별 예상 연결·좌석·지급 횟수 |
| T02 AC-1·4 | UPDATE | 관리자·응원 통합 | 연결 수를 좌석에 사용하거나 중복 송출 | 기존 admin-api, race-cheers, race-golden-cheer 중 영향받는 사례에서 5개 연결 3석과 요청별 송출·과금 1건 |

### 의도적으로 제외하는 테스트

- 기존 검사 파일에서 보호한다. 새 영구 도구·테스트 파일, 브라우저 자체 SSE 구현, 원격 운영 배포와 실제 사용자 자산 사용은 제외한다.

### 검증 실행

- **구현 중**: 각 작업에서 pnpm install --frozen-lockfile 후 pnpm exec tsx --test tests/race-stream.test.ts tests/race-achievement-view.test.ts를 실행한다. 인증 Promise를 보류한 상태에서도 race와 다른 관중이 먼저 전달되며 새 좌석은 없는지 확인한다. 같은 계정 3연결과 게스트 2연결에서 5연결·3명·3석, 첫 창 종료 후 4·3·3, 마지막 계정 창 종료 후 2·2·2다. 다른 계정·같은 세션·다른 세션, 인증 재시도·순서 역전·퇴장 후 응답·외형 갱신·닉네임 재조회·증표 오류를 포함한다.
- **태스크 완료 전**: 매번 pnpm lint 및 pnpm typecheck. T02는 pnpm test:race, pnpm exec tsx --conditions=react-server --test tests/admin-api.test.ts, pnpm build를 실행한다. 변경한 배포 검사에 node --check와 로컬 모사 입력으로 계정별 예상 수를 대조한다. 관리자 검사도 전용 admin_test_<hex> DB에서 ADMIN_TEST_DATABASE_URL과 DATABASE_URL을 일치시켜 실행한다. 나머지 두 DB 스위트는 임시 루프백 PostgreSQL의 전용 betting_test_<hex>, achievements_test_<hex>에서만 각각 pnpm test:betting:db와 pnpm test:achievements:db를 실행한다. 테스트 전용 URL과 DATABASE_URL만 격리 DB로 지정한다. 전제 미충족 시 실패 사유와 대체 증거를 구분한다.
- **Feature 완료 전**: 설정된 local verify 전체 검사를 수행한다. 공개 응답·로그·화면 자료에 증표·세션·계정 식별자가 남지 않음을 확인한다. 실제 두 이미지 교체는 배포 로직 변경이 없어 제외하고 기존 handoff·복귀 테스트 및 배포 검증 기대값을 확인한다.
- **수동/UI 검증**: 임시 Playwright로 홈과 경기장, 별도 로그인 세션과 게스트를 열어 동일 계정의 공개 키와 ‘나’ 표시, 로그인 지연 시 중계 유지, 닉네임·응원 위치와 첫 창 종료 후 남은 창의 발신을 확인한다. 46명과 47번째 본인, 중복 창, 빈자리 승계를 로컬 고정 입력으로 검증한다. 실제 서버와 모사 입력의 증거를 구분해 메인에 전달한다.
- **전체 테스트 필요 여부**: Yes — 중계·사용자 권한과 지급 경계가 연결되어 설정된 전체 검사와 위 집중 검증을 수행한다.

#### 검수 반영 시나리오

- T01·T02. 계정 A의 세션 a와 b에서 한 명으로 합류한 뒤 a만 만료시키고 그 창에서 B로 재로그인한다. b는 A의 키·순서·좌석과 발신 권한을 유지한다. a의 이전 본인 표시 제거와 발신 거부, B의 다른 키와 별도 입장, 늦은 a 인증 응답 폐기 및 b 연결 종료 전후의 닉네임을 확인한다.
- T01 서버 이벤트를 기존 클라이언트 수신 순서로 읽고 T02에서 원복 서버의 race → audience-self → audience → metrics 고정 입력을 새 저장소로 읽는다. 미확정 이벤트 무시, 정상 연결의 본인 키 한 번 확정, 변경 중에도 race 지속, 같은 버전에서 구독 재시작 0회, 교체·원복 시 다른 빌드의 대상별 갱신 최대 1회와 이전 개인 상태 폐기를 race-stream·race-landing에서 검증한다.
- T02. 운영 좌석 함수와 독립적으로 중앙·왼쪽·오른쪽 12회와 중앙 10석의 기대표를 만든다. 47·48번째 대기자가 있는 상태에서 착석자의 중복 창만 닫으면 변화가 없다. 마지막 연결 두 개를 차례로 닫으면 47번과 48번이 순서대로 승계한다. 재입장한 이전 사용자는 새 공개 키와 뒤 순번을 받고 각 창에서 본인 하나만 보인다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
