# Implementation Plan: nickname-sequence

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261218053321C9AL7W
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-18
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261218053321C9AL7W-nickname-sequence/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 전환 중 구버전 번호 발급과 이력 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 4ee7d87291f56a1bee46f19a337fd42cd6403c094ecac6f4d4d5bcdc6815cb7b
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: a0541f131063a1c70cb7d52a7c31ec8a23332349d85d5ee5598568eb45eb3700
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 서버 | 기존 Better Auth·Drizzle·PostgreSQL 17 | 가입과 첫 조회가 공유하는 ensureProfile에서 처리 |
| 공통 정책 | TypeScript 순수 함수 | 공개 검증과 직접 입력을 구별하고 기존 클라이언트 호출부를 보존 |

## 아키텍처

1. 기존 프로필은 먼저 읽어 반환한다. 없으면 검수한 형용사와 명사만 무작위 선택하고 INSERT RETURNING으로 확정 이름을 받는다. 서버가 보내는 후보는 조합과 #001이며 번호는 DB가 결정한다. 사용자 PK 경합은 ON CONFLICT DO NOTHING 후 기존 이름을 읽는다. 다른 이름으로 재추첨하지 않는다. 기존 db와 tx에서 하나의 INSERT와 트리거를 같은 트랜잭션으로 실행한다.
2. Drizzle에 계정 참조 없는 자동 별칭 발급 이력(조합, 양의 번호 복합 PK)을 둔다. 전환 시 player_profile 쓰기를 잠그고 검수된 조합의 기존 자동 번호를 중복 없이 채운다. #000과 관객 별칭은 발급 대상과 분리하고 원본 프로필은 수정하지 않는다. 기존 허용 3자리와 이후 정규 4자리 이상만 승인한다. 누락 없는 연속 발급은 조합별 인덱스와 최소 빈 번호 검색으로 보장하고 다른 이름의 이력을 읽지 않는다. 이미 연속으로 채운 긴 구간에 무제한 generate_series를 쓰지 않는다. 1000 이상 LPAD 절단과 부동소수점 변환을 피한다.
3. 프로필 행의 실제 자동 별칭 생성 시점에만 이력을 확정한다. 전환은 쓰기 잠금 상태에서 이력 채우기와 트리거 설치를 한 번에 커밋한다. BEFORE INSERT에서 자동 이름을 식별하고 조합별 트랜잭션 advisory lock 획득 후 별도 SQL로 최소 미사용 번호를 읽어 NEW.nickname을 확정한다. 구버전이 보낸 무작위 후보도 DB가 같은 규칙으로 치환하므로 전환 직후·앱 롤백에도 기존 발급기를 우회할 수 없다. 실제 INSERT된 행만 AFTER INSERT에서 이력에 기록한다. PK 경합으로 생략한 행은 번호를 쓰지 않는다. 기존 별칭 조회와 공개 설정·수동 변경은 건너뛰며 UPDATE로 새 자동 이름을 주입할 수 없게 한다. 동시 중복은 PK와 기존 닉네임 unique가 최종 보호한다. 이력 충돌은 해당 쓰기를 롤백하며 필요시 같은 조합으로 재조회한다. 새 테이블에도 arena_guard_web_write를 적용한다. 기존 프로필 트랜잭션이 롤백되면 이력도 남지 않는다. 자동 발급 후 별개의 외부 OAuth 세션 단계가 실패해도 이미 확정한 프로필은 재사용한다.
4. 운영은 추가 마이그레이션 후 웹을 전환하며 DB 트리거·이력 제거를 통한 롤백은 지원하지 않는다. 구버전은 4자리 자동 이름을 표시하지 못하므로 첫 4자리 발급 이후 복구는 확장 검증을 포함한 호환 버전으로 진행한다. 단발성 reset-test.ts는 0025까지의 허가된 스키마만 대상으로 유지하며 재활성화하거나 실행하지 않는다. 실제 운영 DB 변경과 배포는 제외한다.

## 파일 구조

- src/shared/nickname/{policy.ts,profile.server.ts}, src/shared/db/schema.ts, pnpm db:generate로 만든 drizzle/0027* 및 meta 저널·스냅샷, 필요한 기존 호출부와 표시 검증
- tests/profile.test.ts, tests/profile-db.test.ts, 필요시 기존 경주 표시 테스트. 공개 이름 전달 경로의 고정 길이 검사를 점검한다.
- docs/prd/treadmill-arena-prd.md, docs/prd/authentication-overview.md, docs/prd/runtime-deployment.md

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 이력 보존과 잠금 경계, 점진 배포 호환성을 D001에 남긴다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 3.7의 무작위 번호와 인증의 세 자리 제한을 갱신하고 마이그레이션과 롤백 조건을 명시한다. 기존 DB와 인증 경계를 유지하고 공통 아키텍처나 온보딩 절차에 변경이 없다. 알려진 README 불일치가 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/authentication-overview.md, docs:prd/runtime-deployment.md, docs:prd/local-dev-tools.md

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

- **지원해야 하는 동작**: AC-1~6. Google 첫 세션, 프로필 첫 조회, 저장·재조회, 공개 이름 재사용.
- **전제조건**: PostgreSQL 17, Drizzle 이력 0026부터 업그레이드 또는 새 DB, 테스트 계정과 조합 고정 주입.
- **성공 후 보장**: 프로필 하나에 번호 하나, 독립된 조합별 번호, 사용자 연결 없는 이력, 이전 이름과 변경 기회 보존.
- **중요한 실패 후 보장**: 발급 실패나 바깥 트랜잭션 롤백 때 이력·프로필 일부만 남지 않는다. 재시도 때 번호를 건너뛰지 않는다.
- **의도적으로 지원하지 않는 사례**: 전환 이전에 삭제된 발급 내역 복원, 전역 가입번호 표시, 직접 입력 형식 확대.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·5·6 | UPDATE | 단위 | 무작위 번호·세 자리 강제·직접 입력 완화 | tests/profile.test.ts에서 기존 256개 조합, #000·#999·#1000, 긴 6자 이름, 비정규 #0001·#01과 금칙어·직접 입력 거절을 명시 |
| AC-1~4·6 | UPDATE | 통합 | 빈 번호 누락, 경쟁과 삭제 후 재사용 | tests/profile-db.test.ts에서 두 연결과 고정 조합, 독립 SQL로 실제 이력과 프로필 확인. 기존 충돌 5회 실패 기대를 새 정책으로 대체 |
| AC-3~5 | ADD | 통합 | 동시 최초 조회와 1000번째 발급, 변경 뒤 재사용 | 동일 계정 및 다른 계정 동시 요청, 직접 설정·삭제·rollback, DB에서 1~999 점유 후 #1000 정확 비교. 기존 DB 테스트 파일에 추가 |
| AC-2·4·5 | NONE | 비테스트 | 신규 설치만 통과하거나 표시 누락 | 아래 외부 격리 DB 업그레이드·실패 시험과 표시 경로 대조. 중복 전용 도구는 남기지 않는다 |

### 의도적으로 제외하는 테스트

실제 Google 인증, 운영 DB, 단발 초기화, 모든 이름의 스크린샷 고정은 제외한다. 테스트 세션과 독립 SQL, 실제 표시 경로 검증으로 대체한다.

### 검증 실행

- **구현 중**: pnpm db:generate, pnpm test:auth, pnpm typecheck. 새 SQL 파일과 메타데이터만 변경하며 기존 SQL 변경 금지.
- **태스크 완료 전**: 격리된 127.0.0.1의 profile_test_<hex>에 DATABASE_URL과 PROFILE_TEST_DATABASE_URL을 동일하게 설정하고 pnpm db:migrate, pnpm test:profile:db. 기존 테이블과 프로필 보존 및 재연결 확인. 주 에이전트는 0026까지의 별도 DB에 #000·001·003·466, #466 단독 조합, 관객, 직접 이름을 미리 저장한 뒤 업그레이드한다. SQL 단계 실패를 유도해 테이블·이력·프로필이 그대로임를 확인하고 원인 제거 후 재적용 및 재실행한다. 기존 값과 다음 #002·004, 별도 조합 #001, 동일 계정 1회 및 동시 발급 중복 부재를 검사한다. 전환 전 #001과 #003 보유자를 각각 수동 이름으로 변경·삭제하고 새 연결에서 마이그레이션을 재실행한다. 원 이력 1·3 보존을 SQL로 확인한 후 구버전 형태 INSERT ... #877 RETURNING이 #002로, 새 호출이 #004로, 다시 구버전이 #005로 배정되는지 확인한다. 구버전 후보가 이미 사용 중이어도 같은 이름으로 빈 번호를 배정한다.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting, pnpm test:profile:db, docs-audit.
- **수동/UI 검증**: 6자 조합#1000을 프로필·관중석·일반/황금 응원·전광판·랭킹·관리자 경로에서 검증한다. 기존 UI가 허용하는 말줄임 외에는 대체 이름이나 거부가 없는지 소스·고정 입력과 실제 가능한 브라우저 화면을 대조한다.
- **검수 보완**: scripts/local-reset.ts의 전체 초기화 대상에 발급 이력을 포함한다. 격리 DB에서 커밋 전 중단·복구와 성공 후 복구를 확인한다. 운영 중인 기존 웹은 공개 검증기만 선배포한 후 0027로 전환하며 기존 발급기로 #1000 경계를 검증한다.
- **전체 테스트 필요 여부**: Yes — 인증과 관중 표시, 거래 시스템에 공유되는 규칙이다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
