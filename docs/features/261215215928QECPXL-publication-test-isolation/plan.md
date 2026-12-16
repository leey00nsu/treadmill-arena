# Implementation Plan: 리플레이 게시 테스트 격리

## 개요

- **기능 ID**: 261215215928QECPXL
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261215215928QECPXL-publication-test-isolation/decisions.md
- **Plan 검수 Decision**: 결정: changes_requested — 늦은 성공 관찰과 배포 실패 영향 확인 보강
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 90629b57de6bcce2d2c439934903c7cce3e1c733212ed514c6d2d6c05fa34d9b
- **Plan 검수 Plan Hash**: f6301dd1dcadc829a791f0803923a50daba3393616f7568b6de1aaba6572f919

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 실행 환경 | Node 22.23.2, pnpm, tsx, node:test | Dockerfile과 같은 Node 버전에서 실제 HTTP 요청과 중단을 관찰한다. |

## 아키텍처

기존 runRaceLoop → createPublisher → 로컬 HTTP 서버를 유지한다. 전역 setTimeout 모의를 두 곳 모두 제거한다. 실제 낙하 응답을 미완료로 유지하고 기존 4초 기한이 실제 중단하도록 기다린다. 가짜 단조 시계만 4001ms로 설정해 두 번째 예산 9999ms를 검증한다. 첫 응답의 close를 중단 전에 구독하고 정리 전 제한된 시간 안에 확인한다. 늦은 성공 검사는 I/O 없는 별도 준비 객체의 짧은 양수 기한과 수동 시계를 이용해 두 시도를 차례로 만료시키고 지연 성공을 해제한다. 두 준비 Promise가 모두 완료된 것을 관찰하고 setImmediate로 후속 처리까지 넘긴 뒤 최종 게시 0건과 실패 기록 0건을 다시 확인한다. 임의 sleep이나 전역 시계 변경에 의존하지 않는다.

## 파일 구조

- tests/race-publication.test.ts 한 파일. 두 서버의 종료 콜백을 기다리고 열린 연결을 닫는다. 게시자 close를 실패 경로에도 등록한다. 병렬 요청이 취소된 경우 종료 후 오류가 새지 않도록 한다.
- src, Dockerfile, 의존성과 배포 설정은 그대로 유지한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 실제 HTTP 시간과 테스트 예산 계산을 분리한다. 로컬에서 약 4초를 추가로 기다리는 대신 제품 코드에 테스트 전용 인터페이스를 도입하지 않는다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 기존 경주 사이클과 runtime-deployment.md의 검사·배포 절차를 그대로 따른다. 테스트 내부 연결 수명만 변경하며 공용 문서와 알려진 불일치가 없다.
- **Targets**: -

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

## Verification Contract

### 변경 분류

- **유형**: BUG_FIX
- **위험도**: LOW

### 관찰 가능한 계약

- **지원해야 하는 동작**: 손상 검출, 중단된 실통신, 남은 시간만 재시도, 늦은 성공 폐기.
- **전제조건**: 로컬 루프백 포트, 격리 임시 저장소, 컴파일된 경주 워커.
- **성공 후 보장**: 새 실행마다 비동기 예외 없이 종료하고 유효한 재시도만 한 번 게시한다.
- **중요한 실패 후 보장**: 중단된 응답이 닫히고 손상 2회 또는 기한 만료 시 게시하지 않는다. 검사가 실패하면 배포 성공으로 보고하지 않는다.
- **의도적으로 지원하지 않는 사례**: 외부 S3 대상 실험, 운영에 장애 주입, 실패 무시.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 FR-1 | UPDATE | 통합 | 전역 시계 간섭, 연결 누수, 취소 번복 | PUT 4건과 실패 순서 1·2, 게시 0, 지연 시 관측된 응답 종료와 예산 4000·9999 및 게시 1, 두 만료 후 게시 0 |
| AC-2 FR-2 | NONE | 비테스트 | 구 버전을 정상 배포로 오인 | 기존 배포 내역과 실제 ready 응답의 SHA 대조 및 실시간 이벤트 확인 |

### 의도적으로 제외하는 테스트

- 내부 HTTP 파서 강제 조작과 영구 신규 테스트를 추가하지 않는다. 기존 테스트 파일을 강화한다.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 pnpm build:race. pnpm exec tsx --test tests/race-publication.test.ts로 수정 전 현상과 변경 후 동작을 구분한다. 로컬 미재현 가능성을 기록한다.
- **태스크 완료 전**: 같은 파일을 독립 프로세스로 10회 연속 실행해 각 종료 코드와 실패·건너뜀·취소·종료 후 비동기 예외를 확인한다. pnpm lint, pnpm typecheck, pnpm test:race, git diff --check도 실행한다.
- **Feature 완료 전**: 주 에이전트가 local verify의 8개 검사와 병합 검증을 확인한다. 운영 검증은 병합 및 정리 이후에만 가능하다.
- **수동/UI 검증**: 주 에이전트가 원격 대상과 커밋을 공유하고 main을 일반 푸시한다. Coolify에서 같은 SHA의 배포 finished 및 running:healthy, 운영 /api/runtime/ready의 active와 version, /arena 200, /api/races/current 및 /api/races/events의 race 이벤트와 경주 진행을 확인한다. 실패 시에도 활성 SHA와 준비 상태, 경기장 HTTP 응답, 실시간 이벤트를 다시 조회한다. 이전 버전의 정상 유지·서비스 저하·확인 불가를 구분해 오류 단계와 함께 보고하고 비밀값은 남기지 않는다.
- **전체 테스트 필요 여부**: Yes — 실제 배포에 사용하는 Dockerfile 검사와 빌드를 모두 유지한다.

## 관련 문서

- [Spec](spec.md) · [D001](decisions.md) · [Tasks](tasks.md)
