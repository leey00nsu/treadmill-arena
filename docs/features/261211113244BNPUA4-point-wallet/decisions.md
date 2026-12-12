# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: point-wallet 결정 (2026-12-11)`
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

## D001: 계정별 거래와 보상 자격 (2026-12-12)

- **Context**: SC-01~03을 반영한 스펙을 사용자가 A로 승인했다. 여러 탭이나 경기 이벤트가 같은 잔액을 변경할 수 있다.
- **Constraints**: 잔액과 원장은 함께 커밋하며 아직 실제 베팅 상태를 제공하는 기능이 없다.
- **Options**: 조건부 갱신만 사용하면 자격 조회와 지급 사이의 경합을 별도로 조정해야 한다. 계정 행 잠금과 거래 키를 병행하면 계정 단위로 순서를 확정할 수 있다.
- **Decision**: 계정 잠금 후 서버 시각과 자격을 검사하고 조건부 잔액 변경과 유일 키 원장 삽입을 한 트랜잭션에서 처리한다.
- **Rationale**: 재시도와 동시 차감을 구별하고 미확인 구제 지급을 막는다.
- **Trace**:
  - **DOING 시작 시점**: 계정 행과 실제 DB 세션, 신규 원장 추가 경계를 확인했다.
  - **DONE 전 확정 시점**: 3963787의 공용 거래와 e9f7689의 지급 규칙을 격리 PG17에서 검증했다. 독립 연결의 동시 차감은 한 건만 커밋됐고 원장 실패는 전부 롤백됐다.
  - **머지 후 확인**: 병합 전이다.
- **Evidence**:
  - **Commit**: 기준 45212e4의 src/shared/db/schema.ts, src/shared/auth/access.ts, src/app/auth/return/route.ts
  - **Test/Log**: [검증 절차](./plan.md#verification-contract). 아래 지급 결과와 화면, tasks.md의 테스트 실행 기록을 참고한다.
- **Consequences**: 향후 베팅도 같은 계정 잠금 순서에 참여해야 한다. 실제 구제 연결은 베팅 범위다.

### 문서 범위

- docs/features/README.md의 point-wallet 항목은 기본 체크아웃의 미커밋 문서에 있다. README 수정 요청이 없어 등록 상태를 변경하지 않는다.

## SC-01: 출석 기준일

- **Status**: RESOLVED
- **Question**: 매일 10P 출석의 날짜는 언제 바뀌나요?
- **Options**: A. 한국 시간 자정. B. UTC 자정(한국 오전 9시).
- **Recommendation**: A. 한국어 이용자가 보는 날짜와 일치한다.
- **Answer**: 사용자 답변 AAA 중 1번째 A로 한국 시간 자정 선택.
- **Decision**: 서버 시각을 Asia/Seoul 날짜로 환산해 계정별로 하루 한 번만 10P를 지급한다.
- **Spec Refs**: FR-3, AC-1, AC-5

## SC-02: 일일 출석 수령

- **Status**: RESOLVED
- **Question**: 10P를 어떻게 받나요?
- **Options**: A. 경기장 보상 창에서 직접 수령. B. 로그인 상태로 경기장에 처음 들어올 때 자동 지급.
- **Recommendation**: A. 기존 보상 시안의 수령 동작을 살리고 수령 결과를 확인하기 쉽다.
- **Answer**: 사용자 답변 AAA 중 2번째 A로 경기장 보상 모달에서 직접 수령 선택.
- **Decision**: 접속이나 모달 열기만으로 지급하지 않는다. 로그인한 사용자가 받기를 누르면 지급하고 완료 상태와 새 잔액을 보여 준다.
- **Spec Refs**: FR-2, FR-3, AC-1, AC-3, AC-6

## SC-03: 파산 구제 대상

- **Status**: RESOLVED
- **Question**: 경기 전 언제 1P 구제 자격을 평가하나요?
- **Options**: A. 베팅 접수 중 로그인 사용자가 경기장에 입장하거나 다음 편성을 볼 때. B. 매 라운드 베팅이 열릴 때 오프라인 계정까지 일괄 평가.
- **Recommendation**: A. 중간 입장자도 참여할 수 있고 휴면 계정에 지급하지 않는다.
- **Answer**: 사용자 답변 AAA 중 3번째 A로 베팅 접수 중 경기장 입장 또는 다음 경기 편성 시 자동 구제 선택.
- **Decision**: 로그인한 관전자가 BETTING 중 입장하거나 새 편성을 볼 때 서버가 해당 경기의 접수 상태와 구제 자격을 확인한다. 경기별 한 번만 지급하며 오프라인 일괄 지급은 없다. 실제 호출은 베팅 연동 시 활성화한다.
- **Spec Refs**: FR-4, AC-1, AC-4, AC-7

[검토용 변경 비교](./artifacts/change-report.html)

## Plan Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Curie · 01a269de-9a1a-7c23-9b7c-6e4e451705a9 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: `40bd9648b32aa6ea2cb2822174d56dc973ab8aab2bc9ec372aceb83c361a5a18`
- **Reviewed Plan Hash**: `54710a8ea96872d3cf7d246becbeb07f4156eefea5907369091c6b5b2b2e4a2e`
- **Evidence**: 두 해시가 일치했다. 검수 당시 spec.md 42·50행을 plan.md 51·125·130~131행과 대조해 관전 종료자 지급 차단 계약 누락(P1), 기기 시계·시간대 검증 누락(P2)을 지적했다. DB 독립 대조, 마이그레이션 복구, 권한과 문서 영향도 확인했다.
- **보완**: 계정 잠금 후 서버가 현재 경기 관전 여부를 확인하고 미확인 시 지급을 거부한다. 연결 해제 시 원장 0건과 두 시간대 기기 시계 ±24시간의 단일 지급 검사를 추가했다. 미해결 지적은 없다. 최대 1회 검수로 보완 후 변경본의 독립 재검수는 없었다.

## 지급 결과와 화면

- 신규 DB, 기존 사용자 0004 DB와 마이그레이션 실패 전용 DB를 분리했다. 기존 계정은 0P·출석 시각 없음으로 이관됐다. 객체 충돌 후 스키마와 이력이 함께 롤백되고 재적용해도 원장 초기 행이 생기지 않았다.
- 독립 연결에서 10P에 7P 두 건을 동시에 차감해 3P가 남았다. 출석과 구제를 각각 열 번 병렬 요청해 각 한 건만 지급됐다. 출석 선행은 10P, 구제 선행은 1P와 10P로 총 11P다. 자정 전후 두 번 직접 누르면 20P다. 경기 종료·미확인·관전 종료는 신규 지급 0건이다.
- [360px 수령 전](./artifacts/wallet-mobile.png) · [1280px 수령 후](./artifacts/wallet-desktop-claimed.png) · [성공 후 내역 재조회](./artifacts/wallet-confirmed-retry.png). Chrome 터치 모사·키보드와 기기 시계 ±24시간, 두 탭의 동시 수령을 확인했다. SQL상 10P 한 건이다. 실제 4→5·5→6라운드에서도 모달과 중계가 유지됐다.
- 로컬 Better Auth 세션 두 계정의 요청 위조, 계정 전환, 로그아웃 쿠키 거부와 페이지 경계를 확인했다. OAuth 제공자 실제 완료는 검증하지 않았다. Chrome 자정 전환과 WAITING은 응답을 모의했다. 구제는 서버 계약 검증이며 경기 연결은 베팅 단계에서 수행한다.

## Feature Review Round 1/1

- **Status**: Done
- **Decision**: changes_requested
- **Reviewer**: Codex Linnaeus · 01a269ed-f7d5-7e72-938a-f9bcf8df10d4 · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Evidence**: [검수 원문과 대상](./artifacts/review.json). 45212e4..8a71216, 트리 ac8ae113164a975df41fda43d2040f990ea5ad51.
- **보완**: F01 수령 중 탭 복귀 조회를 지급 응답 이후로 직렬화했다. F02 더 보기 일시 오류는 기존 페이지와 커서를 유지하고 재시도한다. 세션 만료·변경은 계속 개인 정보를 비운다.
- **재현 결과**: 배포 빌드와 Chrome에서 POST 응답을 보류하고 탭 숨김·복귀·초점 이벤트를 주입했다. 수정 전 수령 완료 표시 0개, 수정 후 1개다. 210P 수령 확인 후 다음 페이지 503에서 완료 표시·첫 행은 각각 0→1개로 복원됐고 같은 커서 재시도로 두 번째 항목을 확인했다. 수정 후 147건·lint·typecheck·DB 없는 build·문서 분류 검사가 통과했다. 미해결 지적은 없다. 최대 1회 검수 정책으로 검수 대상에서 바뀐 훅은 독립 재검수를 거치지 않았다.
