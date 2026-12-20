# Implementation Plan: point-rankings

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261220042352J6TQGZ
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-20
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261220042352J6TQGZ-point-rankings/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 실패 및 동시성 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 5cabcc7f28cfcac5909265d4b75719aa4b710b6c7249d471e6962583f1623b6e
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 8aeb2168eef57aeff43981fc132bd5dbc106c519b61afbc85c4114066b8cfb18
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

기존 Next.js App Router, TypeScript, Drizzle, PostgreSQL과 픽셀 UI를 사용한다. 공개 규칙을 서버와 클라이언트에 함께 배포하도록 한 태스크로 묶는다.

## 아키텍처

1. AC-4~5. player_profile에 수익·보유액별 NOT NULL DEFAULT false boolean 두 개를 추가한다. 누락 행도 거부가 기본이다. /api/profile 본인 GET과 기존 단일 필드 변경 요청을 확장한다. 세션과 origin을 확인하고 회원만 boolean 한 개를 변경한다. 나머지 설정과 닉네임 변경일을 보존한다. 통합 공개를 끄면 하위 설정을 유지하되 적용하지 않는다. 프로필 저장 후 재조회하고 실패·세션 교체 시 이전 개인 응답과 지연 응답을 버린다.
2. AC-1~3,6. /api/rankings의 points만 별도로 분기한다. 기존 KST 기간 시작 및 asOf 포함, 로컬 경기 시계 유지. devtools.decisions의 가상 승패를 제외하고 실제 bets와 races에서 취소와 무효를 거른다. 회원·경기 단위 유효 정산 WON/LOST의 실제 지급액과 원금 차를 합산하고 승패 경기는 한 번 센다. 영수증 조인으로 합계를 증폭하지 않는다. DRAW는 0이고 미정산·환불도 승패에서 제외한다. 전체는 통산 승패 수와 별도로 현재 user.points에 PENDING 원금 합계만 더한다. bigint 합산 후 안전하게 직렬화한다.
3. AC-4~7. 동일 SQL 스냅샷에서 member AND 통합 공개 AND 해당 동의 AND 10경기 AND (전체 OR 수익 양수)를 만족해야 공개 CTE로 보낸다. 공개 대상만 version·인원·rank·페이지에 반영한다. 금액 내림차순 rank와 내부 키로 안정적인 row_number를 분리한다. 본인은 검증된 회원 세션에 한해 별도로 집계한다. 게스트는 me 없음. 타인에게는 공개 프로필, 선택 지표와 순위만 허용한다. 응답 캐시 공유 금지. 게스트 승격 시 기존 id·시각 유지, 다른 계정 합산 없음.
4. AC-1,4,6,7. 다섯 번째 탭과 기간별 열 이름·부호·천 단위, 본인 공개 설정 안내 및 부족 횟수·비양수 사유를 표시한다. 기존 기본 부문, 20명 페이지, 메달과 내 순위 이동, 갱신 및 빈 화면을 유지한다. /me에는 독립된 두 설정과 공개 범위를 안내하고 개인정보처리방침도 일치시킨다.

## 파일 구조

- src/shared/db/schema*, drizzle/ SQL·메타, src/entities/player-profile 및 src/app/api/profile, src/features/player-profile, src/shared/ui/pixel/privacy-policy.tsx와 관련 세션·프로필 타입
- src/shared/rankings.ts, src/entities/rankings, src/app/api/rankings, src/features/rankings와 해당 CSS
- 아래 계약의 기존 테스트와 공용 문서. 정산 쓰기, 외부 인증 및 포인트 거래 변경 없음.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에서 공개 동의와 같은 시점의 집계를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 공개 및 집계 정책, 본인 API와 개발용 합성 전적 제외를 설명한다. 설치·진입 절차는 동일하다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/local-dev-tools.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 다섯 탭과 공개 스위치 세 개 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~7의 선택 공개와 기간별 순위
- **전제조건**: 격리 PostgreSQL, 고정 KST 경계, 회원·게스트·비로그인
- **성공 후 보장**: 공개 동의한 해당 지표만 노출, 본인 기록과 순위 일치
- **중요한 실패 후 보장**: 잘못된 쓰기·세션 거절 시 설정과 지갑 보존, 조회 실패 시 과거 계정 정보 숨김
- **의도적으로 지원하지 않는 사례**: 과거 날짜의 보유액 복원, 합성 승패로 수익 추정

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1~7 tests/rankings-db.test.ts | UPDATE | 통합 | 경계·영수증·미정산 중복, 숨긴 계정의 순위 간섭 | 주·월 시작 직전/정각과 종료 포함, 9/10, +15·0·음수, 100→100→160 및 환불, 0 보유, 공동 1·1·3과 21번째, 승격 전후 직접 합산 |
| AC-1,4~7 tests/rankings-api.test.ts | UPDATE | 통합 | 숨긴 값 또는 식별자 유출, 잘못된 요청 | 공개·비공개·게스트·본인 JSON 허용 키와 상태, 기존 네 부문 |
| AC-4~5 tests/profile-db.test.ts, tests/profile.test.ts | UPDATE | 통합·단위 | 기본 동의·다른 필드 덮어쓰기 | 누락·기존·신규, 독립 토글·통합 우선·거부 전후 저장값 비교 |
| AC-1~7 브라우저 및 마이그레이션 | NONE | 비테스트 | 화면 잘림·이전 계정 잔상·부분 적용 | 아래 수동 확인 |

### 의도적으로 제외하는 테스트

실제 OAuth와 외부 배포는 변경하지 않아 격리 세션으로 검증한다. 영구 E2E는 추가하지 않는다.

### 검증 실행

- **구현 중**: pnpm db:generate 및 격리 DB에서 pnpm db:migrate. 담당 에이전트가 기존 DB에 두 번째 컬럼 충돌을 유도해 첫 컬럼·이력 미반영 후 충돌 제거와 두 번 재실행을 확인한다.
- **태스크 완료 전**: pnpm exec tsx --conditions=react-server --test tests/rankings-api.test.ts tests/rankings-db.test.ts, pnpm test:profile:db, pnpm test:auth, pnpm lint → pnpm typecheck → pnpm build 및 git diff --check. DB 테스트는 각기 전용 loopback URL 사용.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting. 동일 코드 검사 결과는 재사용하고 수정 시 관련 검증을 반복한다.
- **수동/UI 검증**: 주 에이전트가 격리 서버에서 데스크톱과 390px로 기간 전환·긴 이름·큰 금액·빈 상태·메달·본인 이동·설정 변경 후 재조회와 세션 교체를 확인하고 비교 보고서에 기록한다.
- **전체 테스트 필요 여부**: No — 공통 검사와 직접 영향받는 DB/API·브라우저 검증으로 제한한다.

## 관련 문서

[Spec](spec.md) · [Decisions](decisions.md)

### 검수 반영 검증 세부 절차

- tests/rankings-db.test.ts에서 전 기간 접수·현 기간 정산, 한 경기 복수 영수증, 로컬 합성 승패 제외, 수익만·보유만 공개하는 회원 및 비공개 최고액을 배치한다. 원금 10에 지급 30, 패배 5와 나머지 상쇄 경기로 +15P를 확인한다. 숨긴 1명 외 동의 21명이라면 공개 21명, 첫 화면 20명과 다음 1명, 본인 위치와 남은 승패 수를 수기로 비교한다.
- 같은 DB 테스트에서 별도 연결의 트랜잭션이 공개 동의 또는 정산을 바꾸는 동안 읽어 커밋 전·후 응답의 금액, 내 순위, 인원, 페이지가 각 시점과 일치하고 경합 중 혼합되지 않음을 확인한다.
- 브라우저에서 계정 변경 직전 A의 랭킹 응답을 지연하고 B로 바뀐 뒤 반환한다. 저장 거절과 재조회 오류를 각각 주입한다. A 정보가 다시 나타나지 않고 거절된 설정은 DB에서 불변이며 정상 비공개 전환 후 새 공개 목록에서 사라져야 한다.
