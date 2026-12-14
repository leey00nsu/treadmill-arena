# Implementation Plan: coolify-compose-compat

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261214130139TPJFPX
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-14
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261214130139TPJFPX-coolify-compose-compat/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 서비스별 쓰기 권한 대조 필요
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: b726e5747e9295d449ad9049c8ae259f5636a6b339e235b472a2caff9a09e650
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: cf560121407715562c24cec346377fe0295829580d4d93bdcac378a82c46d7c9
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 운영 | Docker Compose v2, Coolify | 기존 외부 볼륨과 프록시 유지 |
| 검사 | Node test, docker compose config | 격리된 설정 해석 결과 확인 |

## 아키텍처

관리자와 앱의 외부 database, proxy 및 controller 또는 replays 이름은 Coolify 오류 메시지가 명시한 단순 변수 형식 `${NAME}`으로 제한한다. 비어 있는 경우 Compose가 자체 생성 이름으로 대체하지 않도록 서비스 레이블 값 등 이름 검증 대상 밖에서 각각 `${NAME:?NAME}` 검증을 유지한다. 프록시 레이블 기존 검사를 활용하고 필요시 비밀이 아닌 자원 이름만 추가한다. 환경변수 이름, 외부 속성, 마운트 경로, 접근 권한, 이미지 고정과 교체 절차를 유지한다.

## 파일 구조

- compose.management.yaml, compose.prod.yaml
- tests/race-compose-compat.test.ts
- docs/prd/runtime-deployment.md

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 호스트 이름 검증과 필수값 검증의 분리 근거를 남긴다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 자원 연결 구조와 게임 정책은 유지하고 운영 문서에 허용 표현과 누락 검증을 설명한다.
- **Targets**: docs:prd/runtime-deployment.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | ---- | ---- | ---- |
| release-deployment | UPDATE | docs:prd/runtime-deployment.md | 외부 자원 검사 기준 |

## Verification Contract

### 변경 분류

- **유형**: BUG_FIX
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 두 Compose의 외부 이름 6곳이 단순 치환되고 필수 설정이 검증된다.
- **전제조건**: Docker Compose v2 사용. 실제 자원 생성 없이 합성 입력만 사용한다.
- **성공 후 보장**: 각 볼륨과 네트워크의 기존 이름 및 연결, 서비스별 마운트 유지.
- **중요한 실패 후 보장**: 누락 또는 빈 값은 구성 해석 중 오류로 끝나며 잘못된 자원에 연결하지 않는다.
- **의도적으로 지원하지 않는 사례**: 미리 생성되지 않은 외부 자원 자동 생성과 기존 데이터 이전.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1 AC-1 | ADD | 통합 | Coolify의 외부 이름 거부 및 자원 뒤바뀜 | 오류가 허용한 원본 단순 표현과 명시적 키별 기대값, config JSON의 external, 네트워크 연결, 마운트 source/target 및 read_only 비교 (web 읽기 전용, runner·manager 볼륨 쓰기 가능, manager 루트 읽기 전용, migrate 마운트 없음) |
| FR-1 AC-2 | ADD | 통합 | 빈 이름 자동 대체 | 각 파일에서 각 자원 이름을 하나씩 삭제 또는 빈 값으로 설정한 12건이 비정상 종료하며 해당 키가 오류에 포함 |

### 의도적으로 제외하는 테스트

실제 호스트 자원 생성과 원격 배포는 코드 검증에서 제외한다. 로컬 성공만으로 Coolify 실행 성공을 판정하지 않는다.

### 검증 실행

- **구현 중**: pnpm exec tsx --test tests/race-compose-compat.test.ts. node child_process에서 환경을 명시적으로 제한하고 빈 env 파일과 임시 폴더에서 docker compose config --format json 사용. 실제 .env 로드 및 원문 출력 금지. 정상 및 누락·빈 값 외에 동일한 외부 DB·프록시 이름도 확인한다.
- **태스크 완료 전**: pnpm exec tsx --test tests/race-compose-compat.test.ts tests/race-deployment.test.ts, pnpm typecheck, git diff --check.
- **Feature 완료 전**: pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting.
- **수동/UI 검증**: UI 변경 없음. 운영 문서와 compose 설정 대조 후 실제 배포 단계에서 거부 재발 여부 확인.
- **전체 테스트 필요 여부**: Yes — 운영 배포 경로와 이미지 고정 검사 영향 확인.

## 관련 문서

[Spec](spec.md) · [Tasks](tasks.md) · [Decisions](decisions.md)
