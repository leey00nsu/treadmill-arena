# Implementation Plan: coolify-direct-build

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261214135051GX78H2
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-14
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261214135051GX78H2-coolify-direct-build/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 전환 및 복귀 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: bbd9fe9230e299c76da50bff008bf4373894d129cb5b6458e82d40611265c8c7
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 77d39627dc76c36d08913d942654e25c12b0660f9422b5935933275c8e76ca15
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 배포 | Coolify Dockerfile, 로컬 이미지와 롤링 상태 검사 | main 직접 빌드와 기존 컨테이너 유지 |
| 실행 | Node 22 감독 프로세스, Next 웹과 별도 실행기 자식 | 하나의 배포 단위와 격리된 물리 워커 |
| 권한 | PostgreSQL 17 배포 상태 및 잠금, 영속 볼륨 | 버전별 권한과 경기 경계의 원자적 확인 |

## 아키텍처

D001. 저장소 main 직접 빌드에 필요한 검사를 포함하고 런타임 환경을 이미지에서 제외한다. 기존 배포 전용 워크플로와 관리자·브랜치 연동·공개 제어 경로를 제거한다. 로컬 개발은 유지한다. 동일 배포 단위 안에서 자식을 감독하고 종료 전달과 회수, 자식 비정상 종료 및 재기동을 처리한다. 웹만 프록시에 노출하고 내부 검사는 루프백을 쓴다. 웹은 별도 비특권 사용자 또는 동등한 OS 제약으로 볼륨 쓰기를 차단한다. 실행기만 게시와 정리를 담당한다.

D002. 신규 컨테이너는 호환되는 초기화와 사전 검사를 거친다. 빈 설치, 같은 컨테이너 재시작, 같은 커밋의 다른 컨테이너를 구분한다. 소스 식별과 별개로 고유한 실행 단위 식별자를 사용한다. DB에서 후보 한 개만 허용하고 기존 runtime_state 잠금 및 세대·요청·소유자 대조로 지연 요청을 거부한다. 대기 중에는 기존의 web/runner 신호를 대체하지 않는다. 기존 편성만 중단하고 canSwitch와 정산 조건을 유지한다. 인계 중 후보의 새 신호와 볼륨 확인 후 활성화하고 로컬 준비 응답에 자신의 버전과 활성 여부를 반영한다. 동일 커밋 재배포에서 구버전의 뒤늦은 쓰기와 종료가 새 신호를 덮지 않도록 한다. 기존 컨테이너는 후보가 실패할 때 다시 서비스를 이어갈 수 있어야 한다. DB 연결만 끊겼다고 다른 인스턴스가 진행 권한을 임의로 가져가지 않는다. 세션 잠금과 영속 상태 재조회 등으로 비정상 종료를 식별하고, 5분 대기 만료와 교체 중 복귀, 이전 버전 종료 뒤 단일 재기동 및 저장 상태 재개를 구분한다.

상태 검사 비활성화, 고정 이름·호스트 포트·고정 IP, 미리보기 배포를 배제한다. 관리 도구의 상태 검사 시간은 초기화, 5분 대기와 인계 여유를 포함한다. 프로덕션 자원 변경은 병합 후 별도 진행한다.

## 파일 구조

- Dockerfile, .dockerignore, package.json, .env.example, scripts/runtime/ 실행 진입점과 검사
- .github/workflows/runtime.yml 및 구 운영 Compose, 외부 관리자/제어용 전용 경로 정리
- src/features/race-lifecycle/, src/app/api/runtime/, 필요시 src/shared/db/schema 및 drizzle의 추가형 변경
- tests/race-runtime.test.ts, tests/runtime-db.test.ts, 기존 배포 전용 회귀 검사 및 scripts/runtime/ 로컬 검증 도구
- docs/agents/constitution.md, docs/prd/runtime-deployment.md, docs/prd/race-lifecycle-overview.md

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 직접 빌드와 프로세스 격리 D001, 인계 권한과 장애 복구 D002를 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 기존 상시 운영 요구를 유지한다. 운영 전용 Compose 규칙, 상태 전달과 장애 복구, 실제 배포 절차를 갱신한다.
- **Targets**: docs:agents/constitution.md, docs:prd/runtime-deployment.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| engineering-agent-policy | UPDATE | docs:agents/constitution.md | 운영 이미지와 쓰기 격리 |
| release-deployment | UPDATE | docs:prd/runtime-deployment.md | Coolify 설정과 복구 |
| api-data-contract | UPDATE | docs:prd/race-lifecycle-overview.md | 준비 상태와 인계 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 최초 기동, 재시작, 정상 교체, 경쟁과 실패 복구.
- **전제조건**: 독립 PostgreSQL 17, 동일 리플레이 볼륨, 롤링 기동, 호환 마이그레이션.
- **성공 후 보장**: 한 배포 단위만 다음 편성, 활성 세대와 준비 버전 일치.
- **중요한 실패 후 보장**: 기존 경기와 정산 보존, 중복 지급 차단. 소유권 불명 시 중단.
- **의도적으로 지원하지 않는 사례**: 호스트 전체 장애 중 무중단, 파괴적 스키마 변경, 동시 다중 지역 운영.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 FR-1 | UPDATE | 통합 | 구 배포 경로 잔존 및 이미지 실패 | 기존 race-deployment 및 race-compose-compat 검사를 직접 빌드·실행 계약으로 교체. 실제 Docker 빌드와 초기 DB, 사용자별 쓰기 권한 대조 |
| AC-2 FR-2 | UPDATE | 단위·DB | 조기 인계와 정산 누락 | race-runtime, runtime-db에서 BETTING/LOCKED/RACING 차단, 종료·취소 14999/15000ms 및 미정산 1/0건, 기한 299999/300000ms |
| AC-3 FR-2 | ADD | 통합 | 이중 실행 및 지연 응답 | tests/race-direct*.test.ts 또는 runtime-db 및 scripts/runtime/ 직접 검증에서 서로 다른 실행 ID, 동일 커밋, 동시 후보, 늦은 종료 후 DB 원장·경기 수와 양쪽 HTTP 준비 응답 비교 |
| AC-4 FR-2 | ADD | 통합 | 인계 정지·데이터 손실 | 동일 테스트 범위에서 빌드 오류·후보 중단·DB 단절·교체 중 실패·재시작에 대해 세대와 실제 상태, 이전 버전 재개·복구, 중복 정산 여부 대조 |

추가 판정 기준

- 최초 설치는 구 Compose가 기동되지 않은 환경이다. 구 실행기가 존재하면 자동 인수 금지. 구 배포 중지와 백업, 정산·실행기 종료 확인을 먼저 요구하고 기존 신호가 있는 DB의 무조건 초기화를 차단한다. 이행 실패 시 새 실행기 정지 및 기존 구성 복원 절차를 운영 문서에 포함한다.
- 로컬에서 후보 일반 요청과 SSE는 준비 전 성공할 수 없고, 교체 후에는 새 인스턴스의 current와 SSE를 같은 DB 라운드와 대조한다. 기존 요청 및 종료 후 재접속도 검사한다. 실제 프록시는 배포 후 확인한다.
- 별도 이미지 A/B를 사용한다. A 종료 후 B 장애를 만들고 A 이미지로 재기동하여 이전 경기, 베팅 원장과 리플레이가 보존되는지 확인한다. 진행 경기가 있을 때 이전 이미지가 부재 소유자를 복구해야 하며 새 경기로 덮어쓰면 안 된다. 독립적인 동일 이미지 재시작도 확인한다.
- 빌드/기동 오류 시 기존 버전이 계속 진행하고 대기 시각은 빌드 이후 DB에서 생성되어야 한다. 상태 검사 예산이 초기화·대기·인계 여유보다 짧으면 운영 적용 중단. 자원 부족으로 프로세스가 실패하는 경우를 후보 강제 종료로 모사하고 실제 부하 측정과 구분한다. 기한 만료 시 기존 서비스 재개와 실패한 후보의 재진입 방지를 대조한다.

### 의도적으로 제외하는 테스트

기존 Git/GHCR/관리자 전용 동작은 제거하므로 전용 대역 검사도 대체한다. 실제 원격 설정과 외부 로그인은 로컬에서 증명하지 않는다. 운영 DB와 실제 키는 사용하지 않는다.

### 검증 실행

- **구현 중**: pnpm exec tsx --test tests/race-runtime.test.ts 및 변경한 배포 테스트, pnpm build:init, pnpm build:race. 생성된 DB 변경은 격리 DB에 적용한다.
- **태스크 완료 전**: pnpm typecheck, pnpm test:race, git diff --check. 임시 PostgreSQL 17에 pnpm db:migrate 후 pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts. 직접 검증용 실행 도구와 재현 명령을 반환한다.
- **Feature 완료 전**: 주 에이전트가 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 실행. docker build와 전용 DB/볼륨 및 두 컨테이너로 정상 교체, 대기·인계 실패 복구와 재시작을 관찰한다. 별도 fixture로 원장과 SSE 복구 및 이전 리플레이 읽기를 검증한다.
- **수동/UI 검증**: UI 변경 없음. 로컬 SSE 및 준비 응답, 운영 설정과 소스 대조. 승인 후 원격 설치와 실제 라운드 교체 별도 확인.
- **전체 테스트 필요 여부**: Yes — 경기·베팅·배포 공통 경로 변경.

## 관련 문서

[Spec](spec.md) · [Decisions](decisions.md) · [Tasks](tasks.md)
