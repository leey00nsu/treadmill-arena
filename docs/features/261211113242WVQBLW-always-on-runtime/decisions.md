# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: always-on-runtime 결정 (2026-12-11)`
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

## SC-01: 리플레이 보존

- **Status**: RESOLVED
- **Question**: 종료 경기 재생 파일을 얼마 동안 보관할까?
- **Options**: 24시간 또는 7일. 전적과 원장은 별도 유지한다.
- **Recommendation**: 24시간. 다시보기 기능이 없어 저장 공간을 줄일 수 있다.
- **Answer**: A. 종료 후 24시간 보관
- **Decision**: 경기 종료 기준 24시간 경과한 재생 파일만 정리하고 기록과 원장은 보존한다.
- **Spec Refs**: FR-2, AC-2

## SC-02: 운영 DB 구성

- **Status**: RESOLVED
- **Question**: 운영 PostgreSQL은 어디에서 관리할까?
- **Options**: Coolify 별도 리소스 또는 앱 Compose에 포함.
- **Recommendation**: Coolify 별도 리소스. 앱 재배포와 데이터 관리를 분리한다.
- **Answer**: A. Coolify 별도 DB 리소스
- **Decision**: 운영 PostgreSQL 17은 앱 Compose 수명 주기에서 분리하고 재배포 때 기존 DB를 재사용한다.
- **Spec Refs**: FR-1, AC-1

## SC-03: 계획 배포와 경기 진행

- **Status**: RESOLVED
- **Question**: 배포가 경주 도중 시작될 때 경기를 어떻게 처리할까?
- **Options**: A. 즉시 교체 후 기존 시각으로 복구. B. 계획 배포는 결과와 정산 후 다음 편성을 잠시 막고 교체하고 장애 시 기존 시각으로 복구.
- **Recommendation**: B. 교체 대기가 생기지만 준비 시간 초과와 관전 단절을 줄인다. 배포 실패 시 다음 편성 보류가 영구화되지 않아야 한다.
- **Answer**: B. 현재 경기를 마치고 결과 표시와 정산 후 교체한다.
- **Decision**: 빌드 성공 후에만 배포를 예고한다. 현 라운드의 접수·경주·결과 또는 취소·환급을 마치고 다음 편성을 잠시 보류한다. 새 버전 준비 후 자동 재접속하며 교체 전 취소·만료 시 정상 편성을 재개한다. 갑작스러운 장애는 기존 경기 시각으로 복구한다.
- **Spec Refs**: FR-3~6, AC-3, AC-5~8

[배포 시점별 화면과 동작 비교](artifacts/change-report.html)

## D001: 리플레이 보존 (2026-12-14)

- **Context**: FR-2에서 같은 호스트의 재생 파일을 공유한다.
- **Constraints**: 단일 호스트, 별도 PostgreSQL 17, 기존 데이터 유지
- **Options**: S3 전용, DB 바이너리, 영구 볼륨
- **Decision**: 실행기 쓰기와 웹 읽기를 분리한 영구 볼륨에 게시한다.
- **Rationale**: 고정 레이서와 라이브 관전은 외부 저장소 없이 제공할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: publication.ts의 바이트 검증과 playback.ts의 인접 충돌 파일 경로를 보존한다.
  - **DONE 전 확정 시점**: pnpm typecheck, test:race 291개, 변경 ESLint 및 diff 검사 통과. PostgreSQL 17과 Turbopack에서 두 경기 SSE·GLB·파일 확인, 재시작 후 6개 파일 일치, 86399999ms 보존 및 86400000ms 삭제, 원장과 경기 데이터 불변. 개발 Webpack Edge 오류로 HTTP는 기본 Turbopack 사용.
  - **머지 후 확인**: 통합 전
- **Evidence**:
  - **Commit**: edca82b
  - **PR**: 로컬 통합
  - **Test/Log**: 아래 태스크 01 기록

## D002: 라운드 종료와 배포 직렬화 (2026-12-14)

- **Context**: FR-3/5에서 다음 편성과 배포가 경합한다.
- **Constraints**: 단일 호스트, 별도 PostgreSQL 17, 기존 데이터 유지
- **Options**: 즉시 종료, 메모리 신호, DB 상태 전이
- **Decision**: 기존 경기 트랜잭션 잠금에 배포 세대를 연결한다.
- **Rationale**: 결과 표시와 미정산 건수를 재시작 후에도 판단할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: store.ts와 transition.ts의 지연 종료 시 즉시 편성 경로를 포함한다.
  - **DONE 전 확정 시점**: 0016 생성 및 재생성 차이 없음, 실패 시 부분 적용·이력 0건, 재적용 후 이력 17건. runtime-db 2/2, test:race 293/293, typecheck 및 diff 통과. 잠금 경합, 15초와 정산 조건, 원장 지급 15·미지급 0·환급 10·황금 차감 10P 대조.
  - **머지 후 확인**: 통합 전
- **Evidence**:
  - **Commit**: aa6fdc1
  - **PR**: 로컬 통합
  - **Test/Log**: 아래 태스크 02 기록

## D003: 버전 고정 및 복귀 (2026-12-14)

- **Context**: FR-4/6에 따라 빌드 중 현재 서비스를 유지한다.
- **Constraints**: 단일 호스트, 별도 PostgreSQL 17, 기존 데이터 유지
- **Options**: 즉시 배포, 고정 manifest 배포
- **Decision**: 검증된 이미지 digest를 고정하고 이전 정상 manifest를 보존한다.
- **Rationale**: 연속 변경과 응답 유실에도 배포 대상 확인이 가능하다.
- **Trace**:
  - **DOING 시작 시점**: Compose 교체와 실행 준비를 분리하고 배포 ID와 실행 버전을 대조한다.
  - **DONE 전 확정 시점**: GitHub 호스팅 실행기, 별도 관리 서비스 및 영구 기록, Coolify 대역으로 검사. test:race 311건, typecheck, lint, diff, YAML·Compose와 격리 PG17 복귀·중복 차단 통과. 네트워크 차단 Corepack 실패 후 기본 docker build로 관리 이미지 cbf31c21a1a8 빌드 성공. 실제 원격은 미실행.
  - **머지 후 확인**: 통합 전
- **Evidence**:
  - **Commit**: 326a914
  - **PR**: 로컬 통합
  - **Test/Log**: 아래 태스크 06 기록

## Plan Review Round 1/1 — 상시 실행 배포와 복구

- **Reviewer**: Codex Peirce 01a273f8-8c49-73d3-b2a8-7fbac04b78b8 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Status**: Done
- **Review Round**: 1
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 51b24f1016b64bd0a27b910b128a0cc46b2beea9d8748e110604c8ece430cf73
- **Reviewed Plan Hash**: 858db6e922e589ca87369e451816391c93e9349779345e73311e9c896000b8df
- **Evidence**: 지정 문서 두 개 해시 일치. spec.md 29–34·46–54와 plan.md 40–62·74–99·108–138 대조. 최초 설치의 제어 API 선행 의존, 웹 기동 실패 시 독립 복구 수단, SSE 일괄 전달 판정과 지급 누락 검증을 보완한다.
- **Remediation**: 최초 설치는 전용 빈 DB와 외부 이력을 확인하는 별도 경로로 분리했다. 웹 장애 시 독립 관리 작업으로 세대 확인과 복귀를 수행한다. 설치 실패 재시도, 제어 경로 단절, SSE 개별 지연·일괄 전달, 기대 금액·건수와 SQL 양방향 대조를 검증 계약에 반영했다.
- **Residual risks**: 검수 1/1 종료 뒤 위 항목을 반영한 계획은 재검수하지 않았다. 호스트에서 관리 작업의 실제 실행과 프록시 지연은 아직 검증하지 않았다.

### 태스크 01 · 영구 볼륨 게시와 재생 파일 수명 관리

Mill 01a273fb-2d7e-7630-baea-9a4df7a016db · pnpm typecheck, test:race 291개, 변경 ESLint 및 diff 검사 통과. PostgreSQL 17과 Turbopack에서 두 경기 SSE·GLB·파일 확인, 재시작 후 6개 파일 일치, 86399999ms 보존 및 86400000ms 삭제, 원장과 경기 데이터 불변. 개발 Webpack Edge 오류로 HTTP는 기본 Turbopack 사용.

### 태스크 02 · DB 배포 상태와 경기 편성·정산 경계

Helmholtz 01a27405-17ae-7152-a1ac-5fbd7733fe4f · 0016 생성 및 재생성 차이 없음, 실패 시 부분 적용·이력 0건, 재적용 후 이력 17건. runtime-db 2/2, test:race 293/293, typecheck 및 diff 통과. 잠금 경합, 15초와 정산 조건, 원장 지급 15·미지급 0·환급 10·황금 차감 10P 대조.

### 태스크 03 · 런타임 준비 확인과 배포 제어

Lovelace 01a2740e-4cb5-72b3-b7f0-5ca6be58d463 · pnpm typecheck, ESLint, diff, test:race 295건, 격리 DB 재적용과 runtime-db 3건 통과. 실제 웹과 실행기에서 볼륨 장애·종료·재시작 후 경기 1건. 관리자 DB 13건 별도 확인. 프로덕션 빌드 통과, Edge Instrumentation Node API 경고 7건.

### 태스크 04 · 업데이트 안내와 관전 재연결

Russell 01a27418-4a3f-7f63-bb8c-56f9c2aee9de · pnpm typecheck, ESLint, diff, test:race 301건, 격리 마이그레이션 통과. HTTP/1.1 및 로컬 프록시 2초 간격 변경 5건 114~156ms, 지연 대조 1815~1858ms. 재접속 1좌석·1연결, 제어기 GET만 확인. 운영형 브라우저 검증은 07에서 진행.

### 태스크 05 · 운영 이미지와 Coolify Compose 구성

Bernoulli 01a27420-240d-79e3-8fe5-85c3f8964923 · 운영 환경값 없는 ARM64 Docker 빌드, Compose config, typecheck, 변경 ESLint, diff 통과. 격리 PG17 실패 시 기동 차단·이력 0, 재시도 후 17개와 레이서 12개. 정상 종료 두 경기, 재시작 후 공개 파일 20개 원본 일치, 직접·Nginx SSE 인원/좌석 5회 확인. 운영 Coolify 미실행.

### 태스크 06 · 버전 고정 자동 배포와 실패 복구

Parfit 01a27428-1382-78f3-ae4a-29542549e9a5 · GitHub 호스팅 실행기, 별도 관리 서비스 및 영구 기록, Coolify 대역으로 검사. test:race 311건, typecheck, lint, diff, YAML·Compose와 격리 PG17 복귀·중복 차단 통과. 네트워크 차단 Corepack 실패 후 기본 docker build로 관리 이미지 cbf31c21a1a8 빌드 성공. 실제 원격은 미실행.

### 태스크 07 · 두 버전 통합 복구와 관전 검증

Einstein 01a27435-e5f0-75d1-8a1d-0b48833ee423 · 로컬 이미지 05→06 교체, 초기 실패 후 동일 ID 복구·이력 17건, 두 경기 파일 대조, 강제 종료 후 전광판 9293ms 유지, 잔액 50/40/50P·원장·업적·황금 처리 대조, 복귀 실패 후 신규 베팅 0. Chrome 홈·경기장 1440/390px 게스트·합성 계정 4탭별 자동 갱신 1회와 POST 1건 재전송 0. 직접·Nginx 각각 5건 지연 상한 235ms, 지연 대조 1738~1938ms. 일부 시각 가속, 결과 15초 실제 대기. 원격·OAuth 미검증. [검증 화면](artifacts/change-report.html#verified).

## Feature Review Round 1/1 — 상시 실행 배포와 복구

- **Status**: Done
- **Reviewer**: Codex Herschel 01a27444-ade8-7f82-a8d3-faee083851a6 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: f1a1ac7b8b1fdd0aecc5c9153b5e982e3bf0ea32
- **Pre-PR Reviewed Head**: 75a1351901663410d92c93df5889cd8674588f5d
- **Pre-PR Reviewed Tree**: bae06ee8b981197df1057004f34ce685e12c5191
- **Evidence**: 지정 SHA와 트리, 변경 78개 파일 diff 및 46개 검사 확인. 배포 403 후 교체 고착, 교체 중 광고 8.5초 차감, 공개 준비 미확인, 운영 S3 기동 불가, 복귀 후 재요청 성공 오판, 동일 revision 배포 상태 전파 문서 누락을 지적했다.
- **Remediation**: 401·403은 응답 유실과 구분해 같은 세대에서 이력·브랜치 확인 후 명시적 재시도를 허용한다. 결과 불명은 중복 전송을 막는다. 최초 개방·교체·복귀 모두 공개 준비 응답과 버전이 일치해야 개방한다. 이전 버전으로 복귀한 동일 소스를 새 세대로 재시도하며 실제 활성 상태만 중복 성공으로 처리한다. SWITCHING 전이와 전광판 시계 중단을 같은 트랜잭션에 두고 지연된 기존 프로세스 신호로 다시 차감하지 않는다. 비관리 운영 S3와 로컬 볼륨 경로를 구분하고 중계 문서에 동일 단계의 배포 갱신을 반영했다.
- **Post-review Head**: a7447ba14a60f22fffddd00183684cb5ea84f76f
- **Post-review Tree**: 5897f20b968ddfccfcc31c2483283d4352e27330
- **Verification**: 8개 설정 검사 재통과(경주 314개 포함), 별도 배포 대역 13건과 PG17 runtime-db 3건 통과. 403 재시도, 미확정 요청 보류, 공개 502·버전 불일치, 복귀 후 같은 소스 재배포, 기존 실행기의 반복 신호·광고 시간 불변, S3 실행 조건 확인. 이미지 cbf31c21→527ec720 및 Chrome 4탭으로 verify.mjs 재실행. SSE 직접·Nginx 모두 최대 218ms, 지연군 1755~1921ms. 전광판 잔여 시간 10118ms 유지. 경기별 공개 파일 10·12개, 시드·마이그레이션 17건 이력, 두 복귀 성공과 복귀 실패 접수 0건 확인.
- **Residual risks**: 1/1 독립 검수 뒤 수정한 대상은 재검수하지 않았다. 원격 GitHub Actions·Coolify·Google 인증과 운영 S3 실접속은 미실행이다. Node 런타임의 운영 빌드는 통과했으며 Edge 계측에 Node API 경고 7건이 남았다. 알 수 없는 원격 실행 결과는 운영자 확인을 기다린다.
