# Implementation Plan: admin-operations

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113243ZAWH8H
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113243ZAWH8H-admin-operations/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 검증 항목 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 7e41b4beecdc36c11e8973b57988f627f265049fe171dc8477bc8b59accaad7f
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 84351b46217c2c061522b209742e64fe5f6598c22004788ae5c8d7c7e14cf242
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 관리 화면 | Next.js App Router, TypeScript, 기존 픽셀 컴포넌트·CSS Modules | 접근 검사와 서버 조회를 분리하고 프로젝트의 폰트·탭·대화상자를 재사용한다. |
| 데이터 | PostgreSQL 17, Drizzle, 기존 원장·세션·경주 실행기 | 계정 단위 변경과 이력을 한 트랜잭션에서 처리한다. |
| 관측 | 기존 경기 피드의 읽기 전용 요약과 DB 기록, 관리자 전용 Route Handlers | 관리자 조회 자체가 관전 연결에 더해지지 않도록 한다. |

## 아키텍처

### 01 운영 기록 기반과 보존 주기

- 기존 회원 생성 시각, 경기·베팅·원장·업적·전광판·황금 확성기 기록은 조회 시 조합한다. 세션 생성 성공 시 로그인, 변경 확정 시 닉네임 변경, 서버 시작·경기 준비 실패·DB 재시도·복구 등 기존 데이터에 없는 사건만 구조화한다. 로그인 갱신·단순 방문은 제외한다. 실제 마감·송출 시각과 예정 시각을 구분하고 수집 이전에는 존재하는 증거만 쓴다.
- Drizzle 마이그레이션에 신규 이벤트(종류·원천 고유 키·시각·회원/경기 참조·허용된 결과 코드), 장기 관리자 조치(요청 키·처리자·대상·사유·변경 전후·시각·거래 참조), 업적 최초 달성 및 상태 전환 이력과 필요한 조회 인덱스를 함께 정의한다. 기존 달성 행을 최초 이력으로 이관한다. 원장·보상·기존 활동 재생 금지. 이후 작업은 이 스키마를 사용한다.
- 접속 정보·원문 예외·검토 문구·인증값은 수집하지 않는다. 업무 기록은 해당 트랜잭션에서 저장하고 운영 장애 기록은 서비스 실행을 막지 않도록 한다. DB 단절 중에는 무한 재시도 로그 대신 제한된 메모리 요약 후 복구 시 기록한다. 프로세스까지 사라진 구간을 추정하지 않는다. 경주 실행기에서 시작 및 주기적으로 로그인·시스템만 발생 후 30일 기준으로 나누어 정리한다. 관리자 조치와 도메인 기록은 제외한다.
- PRD의 기존 관리자 제어 범위와 배포 순서를 승인된 요구로 갱신한다. 보류된 후원·AI 조치와 경기 제어·광고 검토는 제외한다.

### 02 관리자 조회와 집계

- /admin 페이지 및 /api/admin 아래의 모든 GET·POST는 getAdminSession으로 현재 DB 세션과 권한을 검증한다. 미인증·일반·권한 상실은 데이터 조회·변경 전 동일한 404, 응답은 private, no-store. 쓰기에는 기존 동일 출처 검증 및 서버에서 확인한 처리자를 적용한다. 권한 상실 시 클라이언트의 이전 응답·확인 상태도 지운다.
- overview는 현재 실행 중인 단일 웹 프로세스의 경기 피드에서 SSE 수·좌석 수와 서버 기준 경기·참여자·시각만 읽는다. 연결을 추가하지 않는다. 자료 없음·오류를 0과 구분한다. 회원 검색은 공개 닉네임과 변하지 않는 대상 키를 조합하며 응답은 최소 필드만 허용한다.
- points는 Asia/Seoul 날짜를 [시작 0시, 종료 다음날 0시)로 바꾸고 전체는 시작 제한을 생략한다. 원장 한 행을 한 범주로만 계산한다. DAILY·RELIEF, 상점·황금 응원·전광판 차감, BET, PAYOUT(무승부 포함), 모든 환급, 관리자 지급·차감을 구분한다. 유형 목록은 실제 기록 상수와 대조한다. 넓은 정수로 합산하고 잔액 총변동은 동일 원장 sum(amount)와 검산한다. 상세 필터와 페이지 이동으로 기간 전체 합계를 바꾸지 않는다.
- logs는 6개 분류에 원천별 식별 키를 부여한다. 유형·회원·라운드·기간·포인트 세부 유형을 서버에서 적용하고 시각과 고유 키 내림차순으로 제한 조회한다. 새로고침 기준 시각과 마지막 키로 페이지를 고정하고 실패 시 재시도한다. 한 거래의 이용 결과와 금액은 참조로 연결하고 중복 합산하지 않는다. 이전 로그인은 소급 생성하지 않는다. 경기 결과와 우승자는 종료 후에만 제공한다.

### 03 수동 포인트 조정

- 회원·방향·양의 정수 금액·기대 잔액·필수 사유·요청 키를 검증한다. 기존 lockWallet로 계정을 잠그고 이미 처리한 요청을 먼저 대조한다. 같은 처리자·키·내용의 재시도에는 원결과를 반환하고 다른 내용은 거절한다. 대상 변경·잔액 불일치·잔액 부족·예약 지급 여유 초과 시 무변경으로 다시 확인한다.
- 기존 원장 함수를 통해 관리자 전용 유형과 조치 참조를 기록하고 잔액·원장·감사 기록을 원자적으로 확정한다. 조치 사유는 관리자 전용이며 이용자 원장 설명은 공개 가능한 문구로 고정한다. 실패는 전체 롤백한다. 회원별 조정과 조회 로그에 같은 조치가 연결되어야 한다.

### 04 회원별 업적 상태

- 기존 계정 잠금과 활동 처리 순서를 공유한다. 미처리 선행 활동을 먼저 확정할 수 없으면 변경을 보류하고 재조회한다. 대상·사유·기대 상태·요청 키를 검증하고 상태가 달라졌다면 재확인을 요구한다. 이력과 함께 수동 전환을 기록하고 동일 키 재시도에는 재지급하지 않는다.
- achievement_completion은 현재 달성 집합으로 유지한다. 수동 ON에도 유효한 처리 완료 활동 근거를 만들고 최초 달성일과 현재 상태를 분리한다. OFF 전에 최초 달성과 이력을 보존하고 대표 슬롯과 미확인 알림 연결을 정리한다. OFF 자체로 달성 평가를 재실행하지 않는다. 보유·장착·소유 시각과 타 업적은 변경하지 않는다. 히든 보상은 획득 이력이 있을 때만 OFF 이후에도 조회·재장착을 허용한다.
- 해제 이후 관련 활동이 발생하면 정상 조건으로 재판정한다. 누적치가 이미 충족된 경우라도 관련 없는 활동이나 과거 이벤트 재시도로 복원되지 않게 한다. 재달성 시 이전 최초 일시를 사용하며 기존 보상은 중복 지급하지 않는다. 랭킹은 현재 달성된 회원·업적당 최초 일시로만 집계한다. 새 기간에 재달성 점수를 더하지 않는다. 공개 프로필, 업적 목록, 대표 슬롯과 보관함 조회를 함께 검증한다.

### 05 관리자 화면과 운영 확인

- 승인된 비교 화면의 정보 순서와 기존 Galmuri·픽셀 토큰을 따른다. 현황, 기간 집계와 거래 상세, 텍스트 태그와 6색을 병기한 터미널형 로그, 회원별 조정으로 구성한다. 픽셀 달력은 월 이동·두 날짜 선택·역전 오류·적용·취소·키보드 초점을 지원한다. 기간 지정 전 임시 선택과 확정 기간을 분리한다.
- 최신 기록 확인 시 읽던 위치와 필터를 유지한다. 로딩·결과 없음·수집 전·오류·다시 시도를 구별한다. 회원 교체 시 사유와 미확정 선택을 지우고 지연된 응답은 무시한다. 확인창에 대상·변경 전후·사유, OFF 보상 유지와 자동 재달성 가능성을 노출한다. 저장 응답 유실 시 같은 요청 키로 결과를 확인하며 새 조치를 자동 생성하지 않는다.

## 파일 구조

- 01 · src/shared/db/schema.ts, drizzle/, src/shared/ 아래 운영 이벤트 기록, src/shared/auth/, src/entities/player-profile/, src/features/race-lifecycle/ 및 서버 시작 진입점. shared는 상위 레이어를 가져오지 않는다.
- 02 · src/app/api/admin/, src/entities/admin/, src/shared/auth/access.ts 재사용, src/features/race-lifecycle/{current.server,stream}.ts. 앱 계층에서 피드와 DB 조회를 결합한다.
- 03 · src/entities/wallet/, src/app/api/admin/points/, 공용 포인트 거래 표시 계약.
- 04 · src/entities/{achievements,collection,rankings}/, src/app/api/admin/achievements/, 관련 보관함과 프로필 표시 코드.
- 05 · src/app/admin/page.tsx, src/features/admin/, src/shared/ui/pixel/의 재사용 가능한 달력 및 기존 픽셀 구성 요소. DB 모듈은 클라이언트에 전달하지 않는다.
- 테스트 · tests/admin-events.test.ts, tests/admin-db.test.ts, tests/admin-api.test.ts, tests/achievements-db.test.ts, tests/rankings-db.test.ts. 신규 파일은 아래 계약에 한정한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001~D003](decisions.md)에서 운영 이벤트의 보존 범위, 수동 변경의 원자성, 회원별 달성과 보유 권리 분리를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD 관리자 범위와 포인트·업적 정책, 인증 문서의 요청별 관리자 검사, 경기 실행기의 로그 수집과 보존 및 접속 집계 경계를 갱신한다. 설치·온보딩 변경은 없으며 README는 편집하지 않는다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 기간 선택, 로그 분류, 관리자 확인창과 접근성 |
| security-privacy | UPDATE | docs:prd/authentication-overview.md | 권한 해제와 로그 노출 제한 |
| observability | UPDATE | docs:prd/race-lifecycle-overview.md | 장애·복구 집계, 로그인·시스템 로그 보존 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~12에 따른 관리자 전용 조회·회원별 변경·이력 확인.
- **전제조건**: 격리 PostgreSQL 17, 일반·관리자·해제된 계정, 고정 한국 시각과 가상 경기·거래 기록.
- **성공 후 보장**: 현재 상태·원장·조치 기록이 동일한 결과를 설명하며 중복 처리가 없다.
- **중요한 실패 후 보장**: 거절·중간 실패는 무변경, 응답 유실은 원결과 확인, 로그 기록 장애가 경기 진행을 중단하지 않는다.
- **의도적으로 지원하지 않는 사례**: 호스팅 배포, 다중 인스턴스 통합 접속 수, 과거 로그인 복원, 경기 제어·광고 검토·보상 회수.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-5~8 | ADD | 단위·DB 통합 | 중복 수집, 정리 경계, 비밀 노출 | admin-events와 admin-db에서 저장 행·시각·필드 직접 비교, 정확히 30일 전과 전후 1초 및 영구 이력 대조 |
| 02 AC-1~8 | ADD | API·DB 통합 | 권한 상실 뒤 조회, KST 중복, 누락 페이지 | admin-api와 admin-db에서 404, 고정 원장 손계산, 동시각 키 목록, 연결 전후·종료 전 비공개 확인 |
| 03 AC-1·4·9 | ADD | API·DB 통합 | 중복·경합·부분 반영 | admin-api와 admin-db에서 동시 동일 키·다른 키·잔액 경계·강제 실패 후 잔액, 원장 수, 조치 수를 SQL로 대조 |
| 04 AC-1·10~12 | ADD | API·DB 통합 | 타인 변경·잘못된 재달성 | admin-api와 admin-db에서 회원 두 명의 ON/OFF·권한 해제·동시 재시도·실패 롤백 및 조치 행 비교 |
| 04 AC-11~12 | UPDATE | DB 통합 | 히든 보상 유실·재지급·기간별 순위 중복 | achievements-db와 rankings-db에서 대표·알림·소유·장착·기간 전후 최초 일시와 다음 활동 확인 |
| 05 AC-1~12 | NONE | 수동 브라우저 | 모바일 넘침·포커스·잘못된 조치 | 승인 시안 및 아래 실측과 DB 대조. 별도 상시 브라우저 도구 도입 없음 |

### 실패와 경계 조건 확인

- 01 admin-events에서 운영 로그 기록기에 연속 오류를 주입하고 실제 실행기 호출 경계를 통과시켜 경기 처리와 다음 단계 진행이 계속되는지 확인한다. 반복 횟수가 버퍼 한도를 넘어도 크기가 제한되며 복구 뒤 요약이 한 번 기록되고 재시도로 중복되지 않아야 한다.
- 02 admin-api와 admin-db에서 원천 회원·세션·내부 오류·원문에 서로 다른 합성 표식 값을 넣는다. 목록과 상세 JSON 전체에서 해당 값이 없고 05에서 브라우저에 렌더된 로그와 상세에도 없음을 확인한다. 한 주문의 이용과 원장, 경기 정산과 지급 등 혼합 데이터의 예상 사건 키 집합을 미리 적어 전체·분류별 목록을 끝까지 읽고 순서와 중복 여부를 대조한다.
- 04 achievements-db와 rankings-db에서 OFF 전에 처리된 활동을 재전송한 뒤 무관한 새 활동을 넣어도 해제 상태가 유지되어야 한다. 이어서 조건을 채운 관련 활동을 두 번 보내고 최초 달성일로 정확히 1건 복귀, 새 기간 중복 0건, 소유 수 불변을 확인한다.

### 의도적으로 제외하는 테스트

- 실제 Google 계정, 외부 광고 검토 호출, 운영 데이터 변경, 픽셀 단위 스냅샷과 프레임워크 자체 검증은 제외한다. 격리 로그인 fixture와 실제 앱·DB 경계를 사용한다.

### 검증 실행

- **구현 중**: 태스크별 pnpm lint, pnpm typecheck. 01은 pnpm db:generate 후 신규·기존 데이터가 있는 이전 스키마의 격리 DB에서 pnpm db:migrate와 재적용, 충돌을 만든 별도 DB에서 실패 후 부분 변경·이력 미적용과 원인 제거 후 재시도를 확인한다. 01~04 공통 DB 검사는 루프백 admin_test_<hex> 전용 DB에 DATABASE_URL과 ADMIN_TEST_DATABASE_URL을 동일하게 지정한 뒤 pnpm exec tsx --conditions=react-server --test tests/admin-db.test.ts 실행. 그 외 DB는 거부한다.
- **태스크 완료 전**: 01은 pnpm exec tsx --conditions=react-server --test tests/admin-events.test.ts, 02~04는 pnpm exec tsx --conditions=react-server --test tests/admin-api.test.ts 추가. 04는 별도 초기화한 achievements_test_<hex>, rankings_test_<hex>에 각각 DATABASE_URL과 ACHIEVEMENTS_TEST_DATABASE_URL 또는 RANKINGS_TEST_DATABASE_URL을 맞추고 pnpm test:achievements:db 및 pnpm exec tsx --conditions=react-server --test tests/rankings-db.test.ts 실행. 05는 pnpm build 후 아래 브라우저 검증. 격리 DB 필요 검사는 태스크 범위로 별도 실행하고 전역 검사 설정은 바꾸지 않는다.
- **Feature 완료 전**: workflow.featureChecks의 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 및 문서 검사. 변경 경계에 걸친 위 태스크 검사를 최종 코드에서 재확인한다.
- **수동/UI 검증**: Chrome 320·390·1440px에서 관리자 200 및 비로그인·일반·동일 로그인 중 관리자 해제 후 404와 쓰기 거부를 확인한다. 두 관전 창과 관리자 조회 시 관전 수 불변, KST 자정·월 경계·역전 날짜·키보드·6개 필터·스크롤·오류·복구·빈 목록·이전 요청 경합을 확인한다. 계정 전환·조정 사유·중복 클릭·저장 후 응답 유실·히든 외형 OFF 유지·관련 활동 재달성과 원장 조회를 확인하고 artifacts/의 비교 화면에 실제 증거를 연결한다.
- **전체 테스트 필요 여부**: Yes — 권한·원장·업적·랭킹·경기 피드와 DB 변경이 연결되므로 빌드를 포함한다.

## 관련 문서

- [Spec](spec.md) · [Decisions](decisions.md) · [Tasks](tasks.md) · [화면 비교](artifacts/change-report.html)
