# Implementation Plan: actions-runtime-publish

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261214115720SV63EF
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-14
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261214115720SV63EF-actions-runtime-publish/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 경계값과 실패별 관찰 기준 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 0bd3bc1cb035c030f2c3df674662ca771b41ef09e2b9d7656e2640f6f78dcd1d
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 5d2b83997d4d230c03aae06c182d097b00a761749b79f19cdde519143b230157
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 실행 | Node.js 내장 fetch와 Actions 작업 토큰 | 배포 작업에서 패키지 설치 없이 실행 |
| 제어 | 기존 TypeScript 관리자와 파일 저널 | 경기 및 복귀 상태 보존 |

## 아키텍처

D001을 적용한다. 관리자의 기존 main/head/template/commit/publish 호출은 인증된 /runtime 조회에 고정 종류의 요청을 한 번에 하나씩 제공한다. 러너는 자기 run에만 응답하며 관리자에게 URL, 토큰, 임의 Git 명령을 받거나 보내지 않는다. 응답은 run, 일회 요청 ID 및 해당 시 pending 식별자(세대와 요청), 종류를 대조하고 크기와 형식을 제한한다. 기존 명령 한도는 유지하고 템플릿 전송에는 별도 상한을 둔다. 작업 종료, 재시작, 유한 시간 초과 시 대기 요청을 폐기하고 HOLD로 전환한다. pending 이전 실패는 원래 작업 재실행, 이후는 recover로 재개한다.

Actions는 GITHUB_REPOSITORY와 고정 API 경로, SHA 검증, 리디렉션 금지를 사용한다. 최초 게시는 현재 작업의 소스와 이미지, 복구와 복귀는 저널에 기록된 릴리스의 소스와 digest에 맞는 Compose를 해당 소스에서 다시 구성한다. 저장소와 main 이력, 단일 파일 트리, 부모, 내용과 커밋을 대조하고 기존 prepared 저장 이후에만 ref를 생성 또는 비강제 갱신한다. 이미 같은 커밋이면 재게시하지 않는다. 충돌이나 출처 불명 시 보류한다. 기존 dispatching 선기록과 배포 이력 대조를 유지한다. 취소는 별도 읽기 작업에서 처리하고 Git 쓰기 요청을 처리하지 않는다.

## 파일 구조

- scripts/runtime/{manager,adapters,controller}.ts 및 필요시 전용 통신 모듈, scripts/runtime/deploy.mjs 및 Git 처리 모듈
- .github/workflows/runtime.yml, compose.management.yaml, tests/race-deployment.test.ts, 필요시 tests/race-runtime-publish.test.ts
- docs/prd/runtime-deployment.md

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001은 배포 권한 경계와 실행 중단 복구 책임을 변경한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 운영 문서가 배포 구성과 복구 계약을 소유한다. 경기 규칙과 개발 설치는 유지한다.
- **Targets**: docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| release-deployment | UPDATE | docs:prd/runtime-deployment.md | 작업 권한 및 복귀 절차 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~3 설치, 교체, 취소, 복귀와 재개.
- **전제조건**: main, production 환경, 고정 저장소와 전용 볼륨.
- **성공 후 보장**: 단일 Compose 커밋과 현재 준비된 버전 일치.
- **중요한 실패 후 보장**: 미확정 배포 중복 전송과 잘못된 버전 개방 방지.
- **의도적으로 지원하지 않는 사례**: 임의 브랜치, 강제 push, 관리자 다중 실행.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 FR-1 | UPDATE | 통합 | 토큰 유출 및 권한 확대 | 워크플로 작업별 권한과 대역 요청 대상, 헤더, 저장 파일의 식별용 값 검사 |
| AC-2 FR-2 | UPDATE | 통합 | 마감 전 교체 및 복귀 누락 | 기존 경주 상태와 외부 호출 순서, 독립 작성한 기대 파일, 이전 digest |
| AC-3 FR-3 | ADD | 통합 | 응답 유실과 재시작 중 중복 반영 | 실제 관리자 HTTP와 러너, Git 및 Coolify 대역의 ref와 요청 횟수, 재시작 저널 |

AC-1은 작업 정의에서 main 조건과 production 환경을 확인하고, 빌드 실패·다른 ref·환경 인증 누락 시 게시 0회, 취소 작업 쓰기 권한 부재를 검사한다. 가짜 Git 토큰이 관리자 HTTP·로그·저널·실제 게시 파일에 없어야 한다.

AC-2는 기존 경주 테스트와 배포 대역에서 신규 빈 DB만 최초 예약, 기존 객체 거절 시 게시 0회, 결과·취소 후 14999ms와 미정산 1건은 차단, 15000ms 및 0건부터 허용, 대기 299999ms 이내만 전환 가능하고 300000ms부터 만료를 확인한다. DB 내부 규칙은 기존 검사와 runtime.ts 및 manage.ts 분기 대조로 확인한다.

AC-3은 저널 재시작 시 게시 직전 부모 일치면 한 번 게시, 게시 직후 동일 head면 추가 게시 0회, 다른 head면 HOLD로 배포 0회를 확인한다. dispatching 이후 응답 유실은 일치 이력만 추적하고 이력 미확정 시 보류하며 추가 배포 0회다. recover는 일치 pending, retry는 실패 확정, cancel은 교체 전 대기만 허용하고 타 세대·기한 만료·교체 후 취소는 효과가 없어야 한다.

### 의도적으로 제외하는 테스트

실제 원격 쓰기와 운영 자격 사용은 분리한다. UI 변경 없음.

### 검증 실행

- **구현 중**: pnpm exec tsx --test tests/race-deployment.test.ts 및 추가한 배포 테스트. 설치, 오래된 소스, 충돌, 취소, 타임아웃, 복귀와 뒤늦은 응답을 검사한다.
- **태스크 완료 전**: pnpm typecheck, pnpm test:race, git diff --check. 가짜 환경값으로 docker compose -f compose.management.yaml config -q 실행.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting.
- **수동/UI 검증**: 운영 문서와 설정 키 대조. 화면 변경 없음.
- **전체 테스트 필요 여부**: Yes — 배포 작업과 공통 빌드가 영향을 받는다.

## 관련 문서

[Spec](spec.md) · [결정 기록](decisions.md) · [Tasks](tasks.md)
