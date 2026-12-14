# Implementation Plan: always-on-runtime

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113242WVQBLW
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113242WVQBLW-always-on-runtime/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 최초 설치·복구 및 검증 기준 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 51b24f1016b64bd0a27b910b128a0cc46b2beea9d8748e110604c8ece430cf73
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 858db6e922e589ca87369e451816391c93e9349779345e73311e9c896000b8df
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 실행 | 저장소 Node 22.23.2 · pnpm 10.34.5 · Next.js 16 · 빌드된 경주 워커 | 동일 이미지에서 역할별 프로세스를 분리한다 |
| 상태 | 외부 PostgreSQL 17 · Drizzle · DB 시계 | 웹과 실행기의 재시작에도 한 시점의 경기와 배포 결정을 공유한다 |
| 배포 | GitHub Actions · 비공개 GHCR · Coolify Docker Compose | 빌드 완료와 실제 교체를 분리하고 검증한 이미지 digest를 재사용한다 |

## 아키텍처

### 01 · 파일 제공 (FR-2)
- 기본 GLB는 public/racers 그대로 둔다. 운영 Compose는 명시적 volume 모드, 기존 S3 환경은 호환한다. 설정 누락을 임시 디스크로 대체하지 않는다. 실행기만 영구 볼륨에 쓰고 웹은 읽기 전용이다.
- 검증을 통과한 replay.gz, falls.json과 선택적 collisions.json을 UUID 임시 디렉터리에 완성한 뒤 같은 볼륨에서 원자적으로 이름을 변경한다. /api/replays/{uuid}/{file}에서 정해진 이름과 크기만 허용한다. gzip 바이트 이중 변환을 금지하고 충돌 파일의 인접 경로를 유지한다. 내부 웹 경로로 바이트 대조 후 동일 출처 주소를 DB에 게시한다. 실패 시 기존 준비 기한·재시도·취소와 환급을 따른다.
- DB 기준 종료/취소 24시간 이후에만 해당 로컬 파일을 소량씩 반복 정리한다. 쓰다 중단한 임시·미게시 UUID는 24시간 경과와 미참조 재확인 후 정리한다. 활성 경기, 외부 주소, 링크, 알 수 없는 경로는 제외한다. DB 오류 시 삭제를 건너뛴다. 원장·전적은 변경하지 않는다.

### 02 · 교체 권한 (FR-3~6)
- Drizzle 추가형 마이그레이션으로 배포 요청 이력과 단일 현재 상태, 버전별 준비 신호를 보관한다. 배포 ID·증가 세대·현재/목표 버전·상태·DB 시각 기한·원인 코드로 중복 요청에 동일 결과를 돌려준다. 호환되지 않는 축소 마이그레이션은 자동 배포 대상에서 제외한다.
- 기존 pg_advisory_xact_lock(1734439525, 1) 아래에서 요청과 새 편성을 직렬화한다. 대기 중 열린 BETTING/LOCKED/RACING은 변경하지 않는다. schedule과 finish.scheduleNext 모두 차단하되 결과 확정·재시도·정산은 계속한다. 마지막 경기의 finishedAt 또는 cancelledAt + 15초 경과와 종료 경기 PENDING 베팅 0건(취소 환급 포함)을 DB에서 함께 재검사한다. 지연 정산 시 전환하지 않는다.
- ACTIVE → DRAINING → SWITCHING → ACTIVE. 최초 설치는 기존 앱 없음이 명시적으로 확인된 경우에만 초기 준비 상태를 만든다. 연결 오류를 첫 설치로 해석하지 않는다. 대기 기한은 요청 후 5분으로 제안한다. 교체 전 취소·만료 시 배포를 포기하고 기존 편성을 재개한다. SWITCHING은 자동 만료로 열지 않는다. 동일 세대의 명시적 성공 또는 복구 확인만 해제한다. 정상 재시작은 배포를 만들지 않고 기존 DB 시각으로 복구한다.

### 03 · 준비 상태와 송출 (FR-3/5/6)
- 제어 요청은 HTTPS에서 서버 전용 배포 자격으로만 처리한다. 사용자 세션과 분리하고 요청 ID·예상 세대·버전·허용 전이를 검증한다. 외부 공개 응답에는 상태·불투명 버전·재시도 정보만 전달한다. 환경값과 인증 정보는 이미지·응답·로그에서 제외한다.
- 웹 생존 확인과 교체용 준비 확인을 분리한다. DB 스키마·기본 데이터, 대상 버전 웹, 최근 실행기 신호와 볼륨 쓰기→웹 읽기 확인을 결합한다. 편성 보류 중에도 준비 검사는 진행한다. 새 프로세스가 구버전 신호를 인계받지 않도록 인스턴스와 시각을 확인한다. 중단 시 SIGTERM 처리와 재시작 정책을 두고 복구 불가능한 루프 이상은 프로세스를 종료해 재시작한다.
- 실제 송출 불능 구간만 기존 전광판 시계와 연결한다. 웹과 실행기 양쪽의 유효 신호로 송출 가능 여부를 갱신하고 마지막 정상 시점 및 종료 시점으로 잔여 시간을 보존한다. 개별 탭 종료는 제외한다. 교체 중 새 베팅 접수와 새 경기 생성을 서버에서 막는다. 재개는 준비 확인 뒤 한 번만 처리한다.

### 04 · 관전자 (FR-3/5)
- 기존 /api/races/current 및 events 초기 스냅샷과 변경 알림에 공개 배포 단계를 전달한다. 경기 revision이 그대로여도 상태 변경을 전달한다. 홈과 경기장의 기존 픽셀 UI로 대기 예고, 결과 유지, 교체 안내를 구분한다. 홈은 기존 정보 범위를 지킨다.
- 교체 중 연결이 끊겨도 안내를 유지한다. 버전 확인을 상한 있는 간격으로 재시도하고 지연 시 수동 재연결을 제공한다. 정상 복구는 새 스냅샷으로 좌석·시각을 복원한다. 버전 변경 시 탭마다 대상별 한 번만 다시 로드한다. 결제·베팅·응원 요청을 재전송하지 않는다. 일반 장애는 기존 오프라인 동작을 유지한다.

### 05~06 · 배포와 복구 (FR-1/4~6)
- 기존 compose.yaml은 개발 DB 전용이다. compose.prod.yaml은 별도 DB 네트워크, 재배포해도 같은 이름의 영구 볼륨, 웹 전용 프록시, 마이그레이션 일회 작업, 웹·실행기 각 하나로 구성한다. DB 준비 → 직렬 마이그레이션 → 멱등 레이서 시드 → 웹 생존 → 실행기 시작 → 결합 준비 순이다. 초기화 실패 시 기동하지 않는다. 빌드 컨텍스트에서 .env*, .git, 워크트리, 로컬 빌드와 로그를 제외한다.
- main push 검증·빌드 → 비공개 이미지 게시 → 단일 배포 작업 순으로 구성한다. 배포 작업은 취소로 교체를 끊지 않고 직렬화한다. 시작 직전 최신 main 여부를 확인한다. Coolify가 읽는 전용 배포 브랜치에 동일 digest로 고정한 Compose만 순차 반영하고 직접 push 자동 배포를 끈다. 기존 서비스 교체는 제어 요청으로 SWITCHING 확인 후에만 배포 브랜치 갱신과 Coolify 대상 UUID 배포를 수행한다. 최신 main이나 latest를 실행 시 다시 해석하지 않는다. 배포 식별자와 대상 버전 준비를 모두 대조한다.
- 직전 정상 Compose와 이미지 참조를 보존한다. 제어 작업 중단에 대비해 별도 재실행 가능한 복구 작업에서 세대·DB 상태와 Coolify 결과를 대조한다. 응답 유실 시 진행 중인 배포를 먼저 조회한다. 구 요청이 실행 중이면 새 교체를 겹치지 않는다. 대상 준비 실패 시 같은 세대에서 이전 manifest를 다시 배포하고 이전 버전의 새로운 준비 신호를 확인한 뒤 연다. 최초 설치 실패·복구 불가·결과 불명은 신규 접수 없이 실패를 기록하고 수동 복구 경로를 제공한다. 실행 전후 실제 호스팅 설정과 원격 동작은 로컬 검증 결과에서 분리한다.

### 최초 설치 및 독립 복구 (AC-1/7/8)
- 운영 앱과 별개로 유지되는 내부 관리 작업을 별도 Coolify 리소스로 준비한다. 고정된 관리 이미지의 제한된 명령만 별도 DB 네트워크에서 실행한다. 앱 컨테이너나 앱 HTTP 응답 없이 DB 상태를 확인한다. 외부로 DB 포트를 열지 않는다. 자동화와 운영자 재실행이 동일한 세대 검사와 기록을 사용한다.
- 최초 설치는 명시적 초기화 입력, Coolify의 해당 대상 배포 성공 이력 없음, 직전 정상 manifest 없음, 관리 작업이 확인한 신규 전용 빈 DB가 모두 일치할 때만 별도 분기로 허용한다. 관리 작업은 스키마 생성 전에도 DB 카탈로그로 빈 상태를 판별한다. 확인 실패·기존 앱 무응답은 거부한다. 초기 배포 ID·digest를 보호된 배포 기록에 먼저 남기고 앱 API 없이 최초 manifest와 배포를 허용한다. 마이그레이션 후 편성 금지 상태를 기본값으로 생성한다. 첫 성공 후 최초 설치 입력을 해제한다.
- 초기화 실패 시 동일 DB·동일 설치 ID의 미완료 기록과 실제 마이그레이션 이력을 확인하고 적용되지 않은 단계와 멱등 시드부터 재실행한다. 결과 불명·다른 데이터가 있으면 중단한다. 기존 DB 재배포는 정상 설치 후 데이터를 넣은 경로로 검사한다.
- 교체 전 확보한 이전 manifest와 세대는 앱 밖에 보존한다. 교체 후 앱 API 불통 시 관리 작업이 DB에서 세대·SWITCHING·목표와 직전 버전을 읽고 Coolify 실행 종료를 대조한다. 같은 세대에서만 복귀 중으로 원자 전환하고 이전 manifest를 재배포한다. DB 접속 자체가 불가능하면 외부 작업 이력에 실패를 기록하고 재개를 금지한다. 이전 버전의 새 준비 확인에 실패해도 실패 이력과 접수 차단을 유지한다.

## 파일 구조

- 01: src/features/race-lifecycle/publication.ts 및 저장 모듈, src/app/api/replays/, .env.example
- 02: src/shared/db/schema.ts, drizzle/, src/features/race-lifecycle/store.ts 및 배포 전이 모듈
- 03: src/features/race-lifecycle/main.ts, src/entities/marquee/timeline.ts, src/app/api/runtime/, 관련 서버 모듈
- 04: src/features/race-lifecycle/{snapshot,stream,current.server}.ts, src/app/api/races/, src/features/arena-playback/ 및 홈·경기장 표시 컴포넌트
- 05: Dockerfile, .dockerignore, compose.prod.yaml, scripts/runtime/, package.json
- 06: .github/workflows/, scripts/runtime/, 운영 절차 문서
- 07: tests/ 및 scripts/runtime/ 통합 검사. 단위별 검사는 각 단계에 포함한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001~D003](decisions.md)에 파일의 보존 범위, 경기와 배포의 직렬화, 이미지 고정 및 복구 방식을 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: ADD
- **Reason**: 기존 S3 전제와 운영 구조를 정정하고 실행기 복구 및 배포 절차를 구체화한다. 로컬 설치 진입점은 유지하며 README는 수정하지 않는다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| engineering-agent-policy | UPDATE | docs:agents/constitution.md | 기존 Compose DB 전용 규칙의 개발 환경 범위와 운영 Compose 구분 |
| release-deployment | ADD | docs:prd/runtime-deployment.md | 설정 이름과 배포 및 복구 절차 |
| api-data-contract | UPDATE | docs:prd/race-lifecycle-overview.md | 중계 상태, 파일 경로와 제어 계약 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~8의 첫 설치, 연속 관전, 계획 교체, 취소와 장애 복구.
- **전제조건**: 단일 호스트와 영구 볼륨, 별도 PostgreSQL 17, 이전 버전과 호환되는 추가형 DB 변경.
- **성공 후 보장**: 검증된 버전의 웹과 실행기가 같은 파일과 경기 정보를 제공하며 다음 편성은 한 번이다.
- **중요한 실패 후 보장**: 교체 전 실패 시 기존 서비스 유지, 교체 후 불명확한 상태에서는 중복 실행·중복 지급 없이 복구 대기.
- **의도적으로 지원하지 않는 사례**: 호스트 영구 손실, 다중 리전, 호환 불가능한 DB 되돌리기.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| ---- | ---- | ---- | ---- | ---- |
| AC-2 | UPDATE | 단위·통합 | 부분 게시, 조기 삭제, 파일 변형 | 원본과 GET 바이트 대조, DB 시계 24h 직전·정각, 활성 경기와 전적 SQL |
| AC-3/5/7 | ADD | 단위·DB | 재시작 즉시 편성, 결제 중복 | 두 연결 경합, 남은 베팅·원장·경기 수 직접 조회 |
| AC-3/8 | ADD | 통합 | 이전 신호로 준비 승인, 광고 시간 손실 | 프로세스별 종료 전후 DB 잔여 시간·주문 순서 및 준비 응답 |
| AC-4/6 | ADD | 단위·브라우저 | 같은 경기 갱신 누락, 무한 새로고침 | SSE 수신 순서, 브라우저 요청·좌석 수와 새 문서 로드 횟수 |
| AC-1/5/7/8 | ADD | 통합·E2E | 빌드 실패 후 교체, 다른 버전 배포 | 대역 호출 순서·digest, 실제 컨테이너 버전 및 DB 마이그레이션 이력 |

### 의도적으로 제외하는 테스트

- 외부 계정 조작·실서비스 전환과 실제 OAuth 완료는 로컬 인수 대상에서 제외한다. 테스트에는 격리 DB, 합성 계정과 로컬 배포 대역만 사용한다.

### 검증 실행

- **구현 중**: 각 변경에 pnpm typecheck 및 git diff --check. 신규 순수 동작 검사는 tests/race-*.test.ts로 두어 pnpm test:race에 포함한다. DB·Docker 의존 검사는 아래 별도 격리 절차로 실행한다.
- **태스크 완료 전**: 01 pnpm test:race (기존 S3·파일 손상·경로·만료·중단). 02~03 pnpm db:generate 변경 검토 후 빈 격리 DB에서 pnpm db:migrate 재적용, 실패 주입 후 부분 스키마·이력 부재와 재시도 확인. DATABASE_URL과 RUNTIME_TEST_DATABASE_URL이 동일한 루프백 runtime_test_<hex>에만 pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts 실행. 모든 경기 단계와 finish.scheduleNext, 실패·취소, 15초 경계, 세대·일시정지와 준비 신호를 SQL로 대조한다.
- 04 pnpm test:race로 중계와 UI 전이 확인. 05 docker compose -f compose.prod.yaml config --quiet 및 운영 비밀값 없는 docker build, 별도 네트워크·볼륨에서 부팅과 마이그레이션 실패 검사. 06 pnpm test:race로 대역에 빌드 실패·배포 중단·중복·이전 버전 복귀·응답 유실 주입, 워크플로 YAML과 실행 명령 검증.
- 07 node scripts/runtime/verify.mjs로 전용 프로젝트에 두 버전과 별도 PostgreSQL 17, 운영형 프록시를 만들고 종료 시 자체 자원만 제거한다. 빈 설치, 두 경기, 교체 전후 버전·SSE·GLB·파일 대조, 웹 및 실행기 각각 강제 종료, 재시작, 정산 지연과 환급, 구버전 복귀·복귀 실패까지 실행한다. SQL로 원장 참조별 지급·업적·황금 응원 중복 0, 전광판의 실제 중단 구간과 순서, 새 경기 건수를 대조한다. 전이 로그와 결과를 tasks.md에 요약한다.
- **Feature 완료 전**: workflow.featureChecks 그대로 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting 전부 실행한다. build는 DB 없이 웹·워커 동시 컴파일을 확인한다. 격리 통합과 수동 관전은 별도 실행 증거를 남긴다.
- **수동/UI 검증**: 홈과 경기장 1440/390px, 게스트·테스트 계정. HTTP/1.1 직접 연결과 프록시에서 초기·후속 SSE가 연결 종료 전 도착하는지 타임스탬프로 비교한다. 업데이트 예고, 결과 유지, 교체 중 단절, 수동 재시도, 한 번의 자동 로드, POST 재전송 없음, 재연결 좌석 및 탭 종료 후 인원 회수를 확인한다.
- **전체 테스트 필요 여부**: Yes — 편성, 정산과 재접속 경로를 함께 변경한다.

### 합격 기준 보강
- 05~07: 빈 설치에서 앱 API 호출 없이 기동, 최초 마이그레이션 실패 뒤 같은 설치 ID로 재시도, 기존 웹 불통 시 최초 분기 호출 0회를 대역 이력으로 검증한다. 신규 웹 시작 실패와 마이그레이션 실패 각각에서 HTTP 제어 경로를 끊고 관리 작업으로 복귀한다. 이전 digest·DB 세대·개방 횟수 1을 대조한다. 복귀마저 실패하면 접수 거부, 새 베팅 행 0, 실패 기록 유지를 확인한다.
- 04/07: 동일 로컬 단조 시계에서 2초 간격으로 구분 가능한 상태 변경 5회를 유발한다. 응답 스트림을 열어 둔 채 각 변경 커밋에서 해당 SSE의 완전한 이벤트 수신까지 직접 HTTP/1.1은 1초 이내, 프록시는 1.5초 이내를 로컬 검사 기준으로 둔다. 누락·역순·다음 변경까지 지연·종료 시 일괄 수신은 실패다. 지연 프록시 대조군으로 판정 자체도 검증한다. 운영 지연 보장 수치는 아니다.
- 02/07: 장애 주입 전 고정 입력의 순위·베팅액·지급표로 계산한 지급액 및 취소 원금, 예상 업적 ID, 황금 응원 송출·취소별 예상 차감·환급과 최종 잔액을 테스트 표에 명시한다. 양수 지급과 미지급 사례를 모두 넣는다. 복구 뒤 사용자·참조별 실제 SQL 행 집합, 금액과 건수, 완료 상태를 표와 양방향 비교해 누락·초과 모두 실패 처리한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
