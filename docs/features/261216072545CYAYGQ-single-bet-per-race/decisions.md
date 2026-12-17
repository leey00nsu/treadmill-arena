# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: single-bet-per-race 결정 (2026-12-16)`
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

## 성능 개선 근거 기록

성능 개선이 목적이거나 결과에서 성능 향상을 주장하는 변경에는 해당 ADR 안에 `### Performance Evidence`를 작성합니다. 일반 변경에 빈 성능 표를 추가하지 않습니다. 아래 형식을 필요한 ADR에 복사하고 실제 측정값으로 채웁니다. 같은 결정의 재측정은 날짜·조건·원본 근거를 보존하며 해당 ADR에 추가합니다. 최초 As-Is와 과거 결과를 최신 수치로 덮어쓰지 않습니다.

1. **구현 전**: Spec의 성능 요구사항과 연결할 지표·단위·개선 방향·목표·허용할 부작용을 정하고 Plan의 Verification Contract에 측정 절차를 기록합니다. 승인된 범위에서 변경 전 기준선을 먼저 측정합니다. 기존 실행 환경에서 실행할 수 없으면 그 이유와 확보 가능한 이전 로그의 출처를 기록합니다. 구현 후의 값으로 과거 기준선을 추정하지 않습니다.
2. **측정 조건**: 전후 각각의 측정 일시·시간대, 코드 commit SHA와 미커밋 diff 식별자(해당 시), 벤치마크 도구·스크립트 버전, 재현 명령·작업 디렉터리·비밀정보를 제외한 설정을 남깁니다. 하드웨어·CPU/메모리·OS·런타임·의존성·배포 설정, 데이터셋의 식별자·크기·seed, 요청 패턴·동시성·부하·측정 시간, 캐시 cold/warm·워밍업·반복 횟수·표본 수·집계 방식을 기록합니다. 성능에 영향을 줄 수 있는 조건 차이는 명시합니다.
3. **구현 후**: 같은 시나리오·지표 정의·환경·부하·도구로 재측정합니다. 시나리오나 cold/warm 결과를 섞지 않고 행 또는 표를 나눕니다. 지표에 맞게 median/p95/p99·최솟값/최댓값·표준편차·신뢰구간 등 실제로 계산한 분포·편차를 함께 남기고 표본 수를 명시합니다. 측정하지 않은 통계값을 만들지 않습니다. 속도 외에 오류율·정확성·CPU·최대 메모리·비용 등 관련 부작용도 확인합니다.
4. **계산과 판정**: 절대 변화량은 `After - Before`, 상대 변화율은 `(After - Before) / Before × 100`으로 기록합니다. 값이 낮을수록 좋은 지표의 개선율은 `(Before - After) / Before × 100`, 높을수록 좋은 지표는 `(After - Before) / Before × 100`이며, 개선율 양수는 개선·음수는 회귀입니다. 0 또는 누락된 기준선의 상대값은 `N/A`와 이유를 적습니다. 퍼센트 지표는 `%` 상대 변화와 `pp` 차이를 구분합니다. 잡음 범위의 차이, 비교 불가능한 조건, 회귀·목표 미달을 그대로 설명하고 모든 변화를 해당 코드 변경의 효과로 단정하지 않습니다.
5. **근거와 전달**: 재현에 필요한 비밀정보 없는 원본 로그·실행별 수치·프로파일·사용한 임시 스크립트/설정은 실제 활성 Feature의 `artifacts/performance/`에 필요한 만큼 보존하고 ADR에서 상대경로로 연결합니다. 기존 프로젝트 벤치마크 코드에는 경로와 revision을 연결하며 새 영구 벤치마크·테스트는 승인된 Verification Contract 범위에서만 추가합니다. `artifacts/change-report.html`에는 같은 수치와 ADR 링크를 요약하고 목표·실측·미측정을 구분합니다. 주 에이전트가 ADR과 보조 산출물을 저장하며 worker는 기존 쓰기 계약 안에서 측정하고 명령·조건·결과·근거 파일 위치를 전달합니다.

추후 추세 비교에는 `api.search.latency.p95`처럼 Feature ID와 무관한 안정적인 지표 키와 시나리오·통계 정의를 사용합니다. 정의·환경·데이터가 달라지면 같은 시계열처럼 합치지 않고 구분합니다. 여러 변경의 개선율을 단순 합산하지 않습니다. `decision add`는 기본 ADR을 만들므로 생성 후 해당 ADR에 아래 성능 항목을 보완합니다.

**가상 계산 예시 — 이 저장소의 실측이 아닙니다:** p95 지연 420 → 250 ms는 절대 변화 -170 ms, 상대 변화율 -40.48%, 개선율 +40.48%입니다. 처리량 120 → 180 req/s는 +60 req/s와 개선율 +50%이며, 동시에 최대 메모리 220 → 250 MiB라면 메모리 회귀 +30 MiB도 기록합니다.

다음 예시의 값은 형식 안내입니다. 실행 증거가 없는 `미측정`이나 `비교 불가`를 완료된 개선으로 표현하지 않습니다. 측정 불가 이유·누락 조건·해결 방법과 실제 후속 작업(필요 시)을 기록합니다. 배포 후 측정이 필요한 경우 개발 환경 수치와 분리하고, 실제 운영 검증 전에는 운영 개선이 확인됐다고 쓰지 않습니다. 이 지침은 기록·리뷰 기준이며 새 자동 벤치마크 실행기나 workflow 승인 게이트를 추가하지 않습니다.

```markdown
### Performance Evidence

- **Requirement / Scenario**: {성능 요구사항·사용자 시나리오·측정 경계}
- **Goal / Guardrails**: {목표와 허용 가능한 오류율·정확성·자원·비용 조건}
- **Status**: {측정 완료 / 미측정 / 비교 불가와 이유}
- **Before Run**: {일시·시간대, 코드 SHA/diff, 도구·스크립트 revision}
- **After Run**: {일시·시간대, 코드 SHA/diff, 도구·스크립트 revision}
- **Environment / Workload**: {전후 환경·데이터·부하·캐시 조건 및 차이}
- **Reproduce**: {cwd, 전후 실행 명령, 비밀정보 없는 설정}
- **Sampling / Statistics**: {워밍업·반복·표본 수·집계·편차·제외한 실행과 이유}

| 지표 / 시나리오 / 통계 | 단위 | 개선 방향 | Before (실측) | After (실측) | 절대 변화 | 상대 변화율 (%) | 개선율 (%) | 목표 / 판정 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| {지표} | {단위} | {낮을수록 / 높을수록} | {값} | {값} | {After-Before} | {값 또는 N/A} | {값 또는 N/A} | {목표 달성·회귀·불확실} |

- **Side Effects / Limitations**: {오류율·정확성·자원·비용·측정 잡음·조건 차이·인과 해석 한계}
- **Evidence**: [Before 원본](artifacts/performance/before.json), [After 원본](artifacts/performance/after.json) — 실제 보존 파일에 맞게 변경
- **Conclusion / Follow-up**: {확인된 효과·미확인 범위·필요한 후속 검증}
```

---

## Spec 결정 확인

## SC-01: 경기당 확정 횟수와 확정 후 동작

- **Status**: RESOLVED
- **Question**: 같은 레이서에 여러 번 추가할 수 있는 기존 방식을 유지할지, 계정당 경기별 최초 한 번만 확정할지?
- **Options**: 기존 방식은 추가 금액을 나눠 걸 수 있으나 관찰 대상과 혼동하기 쉽다. 한 번만 확정하면 실수로 증액할 수 없고 확정 뒤 금액 변경도 불가능하다.
- **Recommendation**: 1회로 제한하고 입력을 완료 정보로 교체한다. 카드 관찰과 카메라 추적은 유지한다.
- **Answer**: 사용자가 “추천한대로 경기당 베팅 1회로 제한”을 요청했다.
- **Decision**: 최초 성공 후 동일 대상 추가와 다른 대상 접수를 서버에서 모두 차단한다. 복구·영수증 재조회는 기존처럼 허용한다. 확정 후에는 다른 카드를 눌러도 관찰만 변경한다.
- **Spec Refs**: US-1, US-2, FR-1~3, AC-1~6, [화면 및 흐름 비교](artifacts/change-report.html)

현행 근거는 src/entities/betting/store.ts의 기존 금액 갱신, src/shared/db/schema.ts의 계정·경기 고유 키, src/features/arena-playback/roster.tsx와 betting.tsx의 관찰/추가 접수 분리다. 변경 전 격리 PostgreSQL 17에서 tests/betting-db.test.ts의 only one target wins contention 테스트가 통과했다. 다른 대상은 차단되고 같은 대상 5P와 1P는 6P로 합산됐다.

---

## D001: 원 영수증을 먼저 확인하고 기존 베팅의 증액을 차단 (2026-12-16)

- **Context**: 지갑과 경기 잠금이 있어도 기존 베팅의 금액을 갱신하는 분기가 추가 차감을 허용한다.
- **Constraints**: 기존 복수 영수증 기반 업적과 정산, 구버전 요청 및 응답 유실 복구 보존.
- **Options**: 클라이언트만 잠그면 직접 호출이 가능하다. 영수증에 경기별 고유 키를 추가하면 기존 복수 영수증과 충돌한다. 계정 잠금 안에서 기존 베팅을 확인하면 두 문제를 피한다.
- **Decision**: 원 요청은 기존 영수증으로 처리하고 새 키는 경기별 첫 삽입만 허용한다. 미발견 영수증의 재시도에는 현재 경기의 본인 미접수 확인도 요구한다.
- **Rationale**: 기존 고유 키, 직렬화, 차감 트랜잭션과 원장 일관성을 유지하며 데이터 변환 없이 새 접수만 제한한다.
- **Trace**:
  - **DOING 시작 시점**: 계획 기준 c55cf66, store.ts의 베팅 갱신과 use-bets.ts의 미발견 복구 경로를 대상으로 한다.
  - **DONE 전 확정 시점**: 지갑 잠금 후 기존 영수증을 우선하고 기확정 신규 키를 거절했다. 미발견 후 본인 베팅과 서버의 열린 경기 여부를 확인한다. 금액 변경 및 스키마 수정 없이 처리했다.
  - **머지 후 확인**: 로컬 통합 전.
- **Evidence**:
  - **Commit**: 기준 c55cf66, 서버 5074d61, 복구 a11d644, 이 기록과 함께 커밋하는 완료 패널.
  - **PR**: 로컬 스쿼시 흐름.
  - **Test/Log**: SC-01의 기존 재현과 [상태 비교](artifacts/change-report.html). 격리 PostgreSQL 17 재실행 29+27건 통과. 15개 계정·경기 조합 확인 시 베팅·영수증·차감 각 15건, 베팅액과 전체 풀 각 115P. 별도 브라우저 확인에서 성공과 충돌 후 503을 두 번씩 주입해 추가 POST 0건 확인. [실제 스크린샷](artifacts/change-report.html#verified).
- **Consequences**: 구버전 UI에서 추가 버튼이 보이더라도 서버에서 거절한다. 기존 누적 내역은 한 경기의 베팅으로 남는다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27dc6-231c-7141-ae76-64211a12081b (Heisenberg the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: a0be7bd9ee618f530f95ba728beb882c8cdaeeb5f5326e12d467f3c3e45f6254
- Reviewed Plan Hash: 9560f4b9e8d4395c2c99912e3de981bc8723f3f9390cd8f9c329a50bea349b18
- Evidence: 두 해시 일치. plan.md 53~54행에 있는 성공·충돌 후 본인 조회 실패가 134행 검증에 빠졌다. spec.md 56행과 plan.md 116·133~135행을 대조해 과거 합산 베팅의 준비 취소와 랭킹 판정 근거가 부족함을 확인했다.
- Remediation: 검증 실행 4~5에 성공 및 충돌 뒤 조회 실패와 복원, 과거 취소 환불과 10전 6승 랭킹 대조를 추가했다. 검수 한도 1회로 변경된 검증 절차는 추가 독립 검수 없이 구현 중 실행한다.



### Feature Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27de5-8e6e-74e1-a43c-c8d2dd836613 (Hypatia the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Base SHA: f092f90ade0c06251dd05b0805b1627783422f61
- Pre-PR Reviewed Head: 1e93507ea060bae3f2a2557aaf796a152b207716
- Pre-PR Reviewed Tree: f40317377cd423cff798e985fe957b2b3b8ec503
- Evidence: use-bets.ts 259~267·332~346행과 roster.tsx 201~203행의 영수증 조회 실패 중 지갑 갱신 및 다음 경기 차단, use-bets.ts 102~104·162~170·321~324·407~418행의 거절 후 새로고침 시 이전 ALL-IN 재시도 가능성. 읽기 전용 검수에서 git diff --check 및 서버 잠금·기존 이력 호환 근거 확인. 런타임 재실행 제외.
- Remediation: 영수증 확인 중에도 진행 중인 지갑 요청을 끊지 않고 독립적으로 지갑을 갱신한다. 현재 경기와 계정 응답이 일치할 때만 만료된 이전 경기의 잠금을 치운다. 조회 장애 중 이번 경기의 확정이 확인되면 실제 베팅을 표시하고 다른 대상·금액이면 기확정 안내를 제공한다. 확정 거절은 저장 티켓에서 즉시 제거하되 현재 화면은 계정 조회 성공까지 입력을 잠근다.
- Verification: 로컬 프로덕션 빌드 Chrome 16라운드에서 영수증 장애 중 다음 경기 전환(경기·조회 응답 모의), 타 탭 10P 선점, ALL-IN 잔액 충돌 후 계정 조회 실패와 새로고침, 성공·동일 대상 충돌·다른 대상 충돌 직후 조회 장애를 확인했다. 6건 모두 원 창의 추가 POST 0건. 지연·선점·키 불일치·저장 차단·미접수·계정 변경 6건도 통과. lint·typecheck·build 및 전체 자동 검사 466개 재통과.
- 잔여 위험: 독립 검수 한도 1회로 검수 대상 이후의 use-bets.ts 복구 변경은 주 작업자가 직접 검증했다. 미해결 지적 없음. 실기기와 외부 OAuth·운영 배포는 검증하지 않았다.



### 문구 교정 (2026-12-17)

사용자가 AC-1·2의 표기를 직접 지정했다. 금액 선택 및 확정 뒤 제목은 ‘5P 예상 지급’처럼 해당 금액만 붙이고, 확정 전 안내는 ‘경기당 1회 베팅 가능 (변경 불가)’로 표시한다. 계산과 동작에 변경이 없는 문구 수정으로 기존 검증 계약을 유지하며 두 화면 폭에서 문구와 지급표를 확인한다.

<!-- lee-spec-kit:workflow-sync sha256:f3b7970b1c5148fe21b521b3d2d89a1f9831000867e30e0229ff542ffd2b70f5 -->
