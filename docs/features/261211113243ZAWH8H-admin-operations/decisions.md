# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: admin-operations 결정 (2026-12-11)`
> 결정 ID는 Feature별로 독립된 번호를 사용하며 Feature ID와 관계없이 `D001`부터 시작합니다.

기록 원칙:

- 새 ADR 생성에는 `npx lee-spec-kit decision add <feature-ref> --title "..." --context "..." --decision "..." --rationale "..." --evidence "..."` 사용을 우선하세요.
- 수동 작성도 마지막 ADR 뒤에 추가해 D001 → D002 순서를 유지하세요. 문서 안내문 앞에 삽입하거나 기존 ID를 재번호화하지 마세요. 같은 결정의 재실행·검증 결과는 해당 ADR의 Trace/Evidence를 갱신하고, 새 선택이나 범위 변경일 때만 새 ADR을 만드세요.
- 모든 ADR은 **Decision(무엇을 선택했는가)** + **Trace(어떻게 고민했고 무엇을 확인했는가)** 를 함께 남깁니다.
- 작성 타이밍을 고정합니다.
  - 태스크 시작(`[TODO] -> [DOING]`): `Context/Constraints`와 `Trace(초기 가설)`를 1~3줄로 먼저 기록
  - 태스크 완료 직전(`[DOING] -> [DONE]`): `Options/Decision/Rationale`를 최종화하고 `Trace`를 보강
  - PR 머지 후: 실제 결과/영향을 `Trace(머지 후 확인)`에 1~2줄 추가
- 모든 ADR에는 최소 1개 이상의 **Evidence 링크**(커밋/PR/테스트 로그 중 하나 이상)를 남깁니다.
- 디자인 시스템 변경이나 예외를 기록할 때는 영향 받는 규칙과 범위, 예외 이유, 제거 조건, 실행 가능한 정본의 동기화 영향을 함께 남깁니다.

---

## Spec Clarification

[관리 화면 초안](artifacts/change-report.html) · 배포보다 관리자 화면을 먼저 진행한다. 스폰서십은 보류한다.

## SC-01: 경기 제어 적용 시점

- **Status**: RESOLVED
- **Question**: 일시정지와 편성 변경을 언제 적용할까?
- **Options**: 현재 경기 정산 후 다음 편성을 대기하거나 베팅 중에는 취소·전액 환급 후 정지한다. 후자는 즉시 멈추지만 정상 베팅도 취소된다.
- **Recommendation**: 현재 경기를 마치고 정지한다. 트랙은 다음 한 경기, 능력치는 다음 편성부터 유지한다.
- **Answer**: 자동 편성, 다음 트랙, 레이서 능력치를 제거한다.
- **Decision**: 제어 없이 경기 상태와 로그를 조회한다.
- **Spec Refs**: US-1, AC-2, FR-1

## SC-02: 광고 제한과 환급

- **Status**: RESOLVED
- **Question**: 관리자가 부적절한 광고를 내리면 어떻게 처리할까?
- **Options**: 대기 건만 30P 환급하거나 송출 중인 건도 전액 환급한다. 후자는 일부 노출까지 무료가 된다.
- **Recommendation**: 대기 건은 전액 환급하고 시작한 건은 즉시 중단하되 자동 환급하지 않는다.
- **Answer**: 광고 검토를 제거한다.
- **Decision**: 광고 검토 및 강제 취소·환급 화면은 제외한다. 기존 자동 검토 정책은 유지한다.
- **Spec Refs**: US-1, AC-2, FR-1

## SC-03: 관리 권한과 업적 보정

- **Status**: RESOLVED
- **Question**: 조회 중심으로 변경한 첫 버전에서 어떤 쓰기 기능을 유지할까?
- **Options**: 조회 전용, 사유를 기록하는 포인트 보정만 추가, 또는 닉네임 제한과 업적 누락 복구까지 포함한다. 조치가 많을수록 오처리 방지 절차가 늘어난다.
- **Recommendation**: 첫 버전은 조회 전용으로 하고 업적·포인트는 상태만 점검한다.
- **Answer**: 조회와 수동 포인트 지급·차감, 업적 ON/OFF를 요청했다.
- **Decision**: 닉네임 제한과 광고 검토를 제외하고 포인트 조정 및 업적 전환만 허용한다. 전환 대상을 SC-06으로 분리한다.
- **Spec Refs**: US-4, AC-9·10, FR-4

## SC-04: 베팅 원금과 총액

- **Status**: RESOLVED
- **Question**: 발행·소비에 베팅을 어떻게 포함할까?
- **Options**: 베팅과 지급을 별도 표시하거나 원장 총입출 기준으로 베팅 차감과 지급 전액을 포함한다. 후자는 거래 규모를 보여 주지만 원금이 양쪽에 들어간다.
- **Recommendation**: 출석·구제 등 발행, 구매·이용 소비, 베팅·지급, 환급을 분리하고 원장 증감 합계도 표시한다.
- **Answer**: 베팅·지급을 분리하는 A안과 분야별 필터를 선택했다.
- **Decision**: 발행과 소비 합계에서 베팅·지급과 환급을 제외한다. 기간은 픽셀 달력으로 선택하고 거래 종류별로 좁힌다.
- **Spec Refs**: US-2, AC-3·4, FR-2

## SC-05: 추가 서버 로그

- **Status**: RESOLVED
- **Question**: 경기·회원가입·로그인·포인트·업적 이외에 어떤 로그를 제공할까?
- **Options**: 핵심만, 서버 오류·재시도·복구 추가, 또는 상품·포인트 사용 서비스의 처리 이력도 구분한다. 상세 분류는 추적이 쉬우나 항목이 많아진다.
- **Recommendation**: 운영 장애와 복구 및 상점·황금 확성기·전광판의 사용 결과를 함께 제공한다.
- **Answer**: 여섯 부문 전체를 선택했다. 터미널 형태와 분류 필터, 분야별 텍스트 색을 요청했다.
- **Decision**: 경기·사용자·포인트·업적·이용 내역·시스템을 한 타임라인으로 제공하며 텍스트 태그와 서로 다른 색상을 병기한다.
- **Spec Refs**: US-3, AC-5~8, FR-3

## SC-06: 업적 스위치 대상

- **Status**: RESOLVED
- **Question**: 업적 ON/OFF는 무엇을 바꾸는가?
- **Options**: 전체 서비스의 업적별 운영 상태 변경, 개별 회원의 달성·해제 보정 또는 둘 다. 회원별 해제는 수집품과 순위에도 영향을 준다.
- **Recommendation**: 전체 이용자에게 업적별로 신규 달성·지급을 중단한다. 이전 달성과 보유 보상은 유지한다.
- **Answer**: B. 개별 회원의 업적 달성 상태를 변경한다.
- **Decision**: 선택한 회원의 개별 업적만 ON/OFF한다. 전체 업적 운영 스위치는 제외한다. 보상과 재달성 정책은 SC-09~10에서 정한다.
- **Spec Refs**: US-4, AC-10, FR-4

## SC-07: 수동 조정 집계

- **Status**: RESOLVED
- **Question**: 관리자가 지급·차감한 포인트는 총 발행·소비에 넣을까?
- **Options**: 발행·소비에서 분리하면 일반 활동 비교가 쉽고 포함하면 원인별 합계에 운영 조정도 반영된다.
- **Recommendation**: 별도 운영 조정으로 표시하고 잔액 총변동에는 포함한다.
- **Answer**: A. 일반 발행·소비와 분리해 잔액 총변동에 포함한다.
- **Decision**: 관리자 지급과 차감을 별도 항목 및 필터로 구분한다. 잔액 총변동에는 지급을 더하고 차감을 뺀다.
- **Spec Refs**: US-2·4, AC-4·9, FR-2·4

## SC-08: 운영 로그 보존

- **Status**: RESOLVED
- **Question**: 새로 수집할 로그인·시스템 운영 이벤트를 얼마나 보존할까?
- **Options**: 30일은 저장량이 작고 90일은 지난 분기 원인 추적이 쉽다.
- **Recommendation**: 30일 순환 보관. 원장·경기·업적과 관리자 변경 이력은 이 만료 정책에서 제외한다.
- **Answer**: A. 로그인·시스템 로그를 30일간 보존한다.
- **Decision**: 발생 후 30일이 지난 신규 로그인·시스템 로그만 순환 정리한다. 원장, 경기, 업적 및 관리자 조치 이력에는 이 정책을 적용하지 않는다.
- **Spec Refs**: US-3, AC-8, FR-3

## SC-09: 회원별 업적과 보상

- **Status**: RESOLVED
- **Question**: 수동 ON/OFF 시 해당 업적 보상도 함께 바꿀까?
- **Options**: ON은 누락된 전용 보상을 지급한다. OFF 때 이 업적으로만 얻은 보상도 회수하거나 이미 지급된 보상은 유지한다. 회수는 상태가 일치하고 유지는 장착 외형에 영향이 없다.
- **Recommendation**: ON은 중복 없이 지급한다. OFF는 해당 업적으로만 지급된 보상을 회수하고 착용 중인 경우 기본 외형으로 대체한다. 다른 경로로 획득한 보상과 다른 업적은 유지한다.
- **Answer**: B. ON 시 보상을 지급하고 OFF 시 기존 보상을 유지한다.
- **Decision**: 회원별 ON 시 미보유 보상만 지급한다. OFF 시 이미 획득한 아바타·칭호와 장착 상태, 보유 이력을 그대로 둔다. 달성 상태와 보유 여부를 분리한다.
- **Spec Refs**: US-4, AC-10·11, FR-4

## SC-10: 해제한 업적의 재달성

- **Status**: RESOLVED
- **Question**: 기존 진행도가 목표를 넘은 상태에서 OFF한 업적은 언제 다시 달성될까?
- **Options**: 관리자가 다시 ON할 때까지 해당 회원만 잠그거나 다음 관련 활동이 조건을 만족하면 다시 달성한다. 후자는 누적 조건에서 바로 복원될 수 있다.
- **Recommendation**: 관리자가 다시 ON하기 전까지 회원별로 자동 재달성을 막는다. 다른 업적의 진행도와 원본 활동은 유지한다.
- **Answer**: B. 해제한 뒤에도 조건을 충족하면 자동 재달성을 허용한다.
- **Decision**: OFF 시 자동 달성 잠금을 걸지 않는다. 해제 처리 자체는 재평가하지 않고 이후 관련 활동에서 정상 판정한다. 누적 조건은 다음 활동에서 바로 다시 달성할 수 있다. 최초 달성일을 보존하고 기존 보상과 랭킹을 중복 집계하지 않는다.
- **Spec Refs**: US-4, AC-10·11, FR-4

## D001: 운영 사건과 도메인 기록의 구분 (2026-12-14)

- **Context**: 회원·거래·경기·달성은 이미 저장되지만 세션 제거 뒤 로그인 일시와 일시 장애는 복구할 수 없다.
- **Constraints**: 승인된 AC-1~12와 불변 원장, 단일 실행 환경.
- **Options**: 모든 이벤트 복제 또는 기존 자료와 필요한 사건만 통합 조회
- **Decision**: 업무 기록은 기존 DB를 참조하고 누락된 사건만 원천별 키로 기록한다. 로그인·시스템에만 30일 순환 삭제를 적용한다.
- **Rationale**: 자료의 보존 주기가 다르며 원장과 단기 로그를 이중 관리하면 내용이 달라질 수 있다.
- **Trace**: src/shared/db/schema.ts, src/features/race-lifecycle/main.ts, src/shared/auth/google-role-sync.ts에서 각각 보관 범위와 기록 시점을 대조했다.
- **Evidence**: a1f7a85, d6046ad · admin-events 2건, admin-db 12건 및 admin-api 7건. 720시간 경계, 장애 복구와 요청별 접근을 검사했다. [운영 로그](artifacts/log.png)
- **Consequences**: 자료의 보존 주기가 다르며 원장과 단기 로그를 이중 관리하면 내용이 달라질 수 있다.

## D002: 운영 조치와 포인트의 원자성 (2026-12-14)

- **Context**: 수동 차감과 베팅이 경합하거나 성공 응답만 유실될 수 있다.
- **Constraints**: 승인된 AC-1~12와 불변 원장, 단일 실행 환경.
- **Options**: 화면에서만 재클릭 제한 또는 계정 잠금과 영속 요청 키
- **Decision**: 서버에서 매번 권한을 확인하고 요청 키·기대 상태·사유를 검증한다. 계정 잠금 아래 잔액·거래·조치 이력을 함께 커밋한다.
- **Rationale**: 중복 지급을 막고 실제 처리자와 거래를 추적할 수 있다.
- **Trace**: src/entities/wallet/ledger.ts의 lockWallet, signedAmount, 예약 한도 및 원장 고유 제약을 확인했다.
- **Evidence**: 7be6c1a · 동일 키 재시도, 기대 잔액과 동시 차감, 원장 거절, 응답 유실을 검증했다. [검사 기록](tasks.md#테스트-실행-기록)
- **Consequences**: 중복 지급을 막고 실제 처리자와 거래를 추적할 수 있다.

## D003: 활성 달성과 최초 획득 분리 (2026-12-14)

- **Context**: 달성을 해제해도 소유한 보상과 최초 달성일을 유지하고 다시 달성할 수 있어야 한다.
- **Constraints**: 승인된 AC-1~12와 불변 원장, 단일 실행 환경.
- **Options**: 달성 정보 완전 삭제 또는 활성 목록과 이력 분리
- **Decision**: 최초 달성 기록과 조치 이력을 영구 보존하고 현재 달성 집합만 바꾼다. 기존 외형과 장착은 유지한다. 다음 관련 활동에 한해 재평가하고 재달성 시 최초 기간으로 복귀한다.
- **Rationale**: 단순 삭제는 히든 보상의 조회와 랭킹 기간을 바꾸고 남은 누적치로 즉시 재달성할 수 있다.
- **Trace**: src/entities/achievements/{rules,store}.server.ts의 반복 판정, collection/store.ts의 히든 필터, rankings/store.server.ts의 completed_at 집계를 확인했다.
- **Evidence**: f1fb87c · achievements-db 22건, rankings-db 5건. 히든 장착 및 최초 기간 재달성을 확인했다. [회원 조치](artifacts/confirm.png)
- **Consequences**: 단순 삭제는 히든 보상의 조회와 랭킹 기간을 바꾸고 남은 누적치로 즉시 재달성할 수 있다.

## Plan Review Round 1/1 — 관리자 대시보드

- **Status**: Done
- **Reviewer**: Codex Heisenberg 01a2739d-7a23-7c82-bafa-4cf64b424820 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 7e41b4beecdc36c11e8973b57988f627f265049fe171dc8477bc8b59accaad7f
- **Reviewed Plan Hash**: 84351b46217c2c061522b209742e64fe5f6598c22004788ae5c8d7c7e14cf242
- **Evidence**: 승인 스펙과 계획을 읽고 메타데이터 제외 해시 일치 확인. AC-8 기록 장애 중 진행, AC-12 무관한 활동·이전 활동 재처리 차단, AC-7 API 및 화면 비공개 필드 검사, FR-3 복수 원천 페이지 중복 검사가 부족하다.
- **Remediation**: Plan 실패와 경계 조건 확인에 기록 장애 주입·버퍼 한계·회복, 민감 표식 부재, 혼합 출처 키 집합, 해제 전후 활동 순서와 재달성 원본 날짜 대조를 추가했다.
- **Residual risks**: 1회 검수 상한으로 변경한 검증 계획은 재검수하지 않는다. 실행 결과와 최종 검수에서 확인한다.

### 구현 검증 01
D001 · Hooke 01a2739f-6484-7992-8b1f-8213c46c975b. lint, typecheck, 경주 컴파일, admin-events 2/2, admin-db 3/3 통과. PostgreSQL 17 신규·기존 달성 이관·재적용·의도한 실패 롤백 후 재시도 통과. 최초 달성일과 보상 유지. 장애 주입 중 96회 경기 게시, 버퍼 32건 제한 및 응답 유실 뒤 복구 요약 1건과 720시간 보존 경계 확인. 프로세스 종료 시 미저장 운영 사건은 유실될 수 있다.

### 구현 검증 02
D001 · Jason 01a273a8-3417-7300-b5f0-1e82859b48bf. lint, typecheck, admin-api 4/4, admin-db 6/6 통과. KST 경계·6분류와 혼합 원천 키·공개 전 정보·720시간 및 권한 회수 검증. admin-api와 admin-db 각각 다른 admin_test_<hex> DB 사용. 별도 프로덕션 빌드에서 Chrome 게스트/일반/관리자 404/404/200, SSE 0→1→2→2→0, 로그 16건 중복 없음 및 원장 합계 50P 일치.

### 구현 검증 03
D002 · James 01a273b1-4d6b-7f01-832a-1bbca20355e1. lint, typecheck, admin-api 6/6, admin-db 10/10 통과. 동일 키 3회 1건 반영, 100P에서 40P 동시 차감 후 60P, 예약액 상한, 감사 기록 실패 후 잔액·거래·조치 전체 롤백, 권한 회수와 성공 응답 유실 복구를 격리 DB에서 확인했다.

### 구현 검증 04
D003 · Boyle 01a273b7-b7a8-77a3-89e1-b378ac6ce67b. lint, typecheck, admin-api 7/7, admin-db 12/12, achievements-db 22/22, rankings-db 5/5 통과. OFF 후 히든 보상 재장착, 무관 활동·과거 활동으로 재달성하지 않음, 최초 기간으로 1회 복귀 검증. 프로덕션 API에서 현재 112개 업적 목록을 확인하고 ops-2의 관전 입문 OFF·동일 요청·ON 후 보유 수와 최초 일시가 원래 값과 같았다. 수동 +50P, -10P도 별도 합계와 잔액 변동 +40P로 확인했다.

## 관리자 브라우저 검증

[비교 보고서](artifacts/change-report.html#verified) · [데스크톱](artifacts/admin-1440.png) · [모바일](artifacts/admin-390.png) · [기간 지정](artifacts/calendar.png) · [터미널 로그](artifacts/log.png) · [회원별 조치](artifacts/members.png) · [업적 변경 확인](artifacts/confirm.png)

### 구현 검증 05
Sartre 01a273bf-188f-7e33-88d3-d98e0eb554c6. lint, typecheck와 프로덕션 build 통과. Chrome 320·390·1440px 키보드·역전·월 경계·Escape, 회원 변경에 따른 사유 초기화, 로그인 해제와 서버 오류·빈 결과·지연 응답·필터·스크롤 유지·합성 표식 부재를 확인했다. 중복 클릭과 응답 유실 후 같은 요청 재확인으로 3P만 한 번 지급됐다. 10회 관전한 회원을 OFF 후 소유 1건 유지, 다음 관전 직후 view-rookie 1건 복귀. 테스트 계정만 사용했다. 별도 지갑 DB 검사에서 0A000이 55000보다 먼저 발생해 기존 테스트 보완을 06에 추가했다.

### 구현 검증 06
D002 · Noether 01a273ca-59d3-79f3-bbeb-d5f0d02110f8. 신규 wallet_test_<hex> DB에서 마이그레이션 후 pnpm test:wallet:db 12/12 통과. 원장 단독 삭제 시 참조 무결성 거절(0A000), 관련 테이블 동시 지정 시 원장 보호 트리거 거절(55000)을 트랜잭션 롤백으로 각각 확인했다. 제품 코드·스키마 변경 없음.

## Feature Review Round 1/1 — 관리자 대시보드

- **Status**: Done
- **Reviewer**: Codex Sagan 01a273cc-1655-7323-ae55-61a62c329c55 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: 554148ccde5340ea83c1925d1c9ec224aa32f45b
- **Pre-PR Reviewed Head**: 2bc8b53cabbeadaef21ebde22f2df0cac59aa5f3
- **Pre-PR Reviewed Tree**: 72f23a6a6f41e9abe288cc5ddd7d41b571b2a145
- **Evidence**: 지정 범위와 해시·문서 8개·변경 코드·마이그레이션·검사 및 브라우저 기록을 읽고 diff --check 통과 확인. AC-4·FR-2의 조회 도중 늦게 커밋한 거래가 합계와 페이지를 어긋나게 할 수 있다. AC-8에서 실패 건수를 반환한 작업도 정상 복구로 기록된다. 인증 문서의 상품 수와 히든 지급 기준도 수정한다.
- **Remediation**: AC-4·FR-2에서 기간 전체 불변 원장의 거래 건수를 기준 시각과 함께 커서 및 세부 필터에 고정한다. 지연 커밋으로 건수가 달라지면 409 LEDGER_CHANGED 응답 후 합계와 첫 페이지를 함께 다시 조회하고 안내한다. AC-8에서 정산·관중·업적 배치가 반환한 실패 및 예외를 연속 재시도로 집계하고 실패가 없는 배치에서만 복구를 기록한다. 중단 시에는 복구로 판정하지 않는다. 인증 문서의 공개 상품 135종 및 최초 달성·소유 기준도 정정했다.
- **Post-review Head**: c2e5adc5eca67a310e5ebe8a1fdb545dc8dbed20
- **Post-review Tree**: 773573f9f6bf19338e749261ae9104ea54ad2185
- **Verification**: PostgreSQL 17 별도 연결의 커밋 전후 커서·필터 회귀 검사 및 3개 배치의 반환 실패·예외·복구 검사 통과. 관리자 이벤트 3, API 7, DB 13개 통과. 업적·랭킹·지갑·보관함 DB 검사 및 lint, typecheck, DB 없이 build, auth, props, race, wallet, betting 재실행 통과. 프로덕션 빌드에서 테스트 계정으로 접근 권한, 1440/390/320px 달력, 재시도와 중복 지급 방지, 필터 요청의 건수 불일치 주입에 대한 실제 409와 자동 갱신을 확인했다.
- **Residual risks**: 지적 3건을 반영했다. 독립 검수 1/1 종료 후 변경된 위 커밋은 별도 재검수하지 않았다. 실제 Google 로그인과 운영 환경은 검증 범위 밖이다. 프로세스 강제 종료 시 아직 저장하지 못한 시스템 로그는 유실될 수 있다.
