# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: daily-round-numbers 결정 (2026-12-21)`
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

[변경 비교 시안](artifacts/change-report.html). store.ts의 편성 시각과 베팅 개시 시각이 같다. stream.ts와 sync.ts의 누적 번호 비교, betting/store.ts의 내역 커서, betting/settlement.ts의 처리 순서를 확인했다. 기존 원장 설명에는 번호가 없어 거래 연결을 통해 표시한다.

## SC-01: 날짜 전환과 식별

- **Status**: RESOLVED
- **Question**: 한국 시간 자정에 어떤 경기부터 새 번호를 적용할까?
- **Options**: 베팅 개시 시 고정하면 경기 중 번호가 유지된다. 자정 즉시 변경하면 같은 경기에서 번호가 달라진다.
- **Recommendation**: 베팅 개시일을 고정하고 취소된 번호도 보존한다.
- **Answer**: 사용자가 베팅 시작일 기준으로 매일 1부터 표시하고 이력에 날짜를 병기하는 제안을 채택했다.
- **Decision**: 실시간에는 일일 번호를 표시하고 과거 기록과 관리자 조회에는 해당 경기 날짜를 함께 표시한다. 내부 누적 순서는 계속 사용한다.
- **Spec Refs**: AC-1, AC-2, AC-3, AC-4, AC-5, AC-7

## SC-02: 테스트 데이터 처리

- **Status**: DELEGATED
- **Question**: 테스트 기록을 삭제하고 새 구조로 시작할 필요가 있는가?
- **Options**: 초기화는 과거 번호 부여를 생략할 수 있고 보존 이전은 기존 기록을 검증에 활용할 수 있다.
- **Recommendation**: 저장된 개시 시각과 순서를 사용해 이전한다.
- **Answer**: 사용자가 테스트 단계이므로 더 나은 구조가 있다면 변경하고 데이터를 삭제해도 된다고 허용했다.
- **Decision**: 개시 시각이 이미 있고 초기화해도 중계와 정산 순서가 필요하므로 데이터는 유지한다. 기존 일자별 기록에도 같은 규칙을 적용한다.
- **Spec Refs**: AC-6, AC-7

## D001: 경기의 순서와 표시 번호 분리 (2026-12-21)

- **Context**: 중계·정산·이력은 날짜에 무관한 순서를 요구한다.
- **Constraints**: 구 실행기와 신규 실행기의 쓰기가 공존하며 기존 티켓과 원장을 유지해야 한다.
- **Options**: 매일 시퀀스 초기화, 조회마다 순위 계산, 편성 시 별도 날짜·번호 저장
- **Decision**: 누적 번호와 UUID를 유지하고 DB 편성 트랜잭션에서 표시 날짜와 번호를 고정한다.
- **Rationale**: 날짜가 바뀌어도 중계 비교와 거래 식별이 안정적이며 실패한 편성은 취소할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: 기존 시각을 사용하고 구 실행기 쓰기까지 포괄한다.
  - **DONE 전 확정 시점**: 경기 개시일·양수 번호를 DB 트리거와 날짜별 트랜잭션 잠금으로 고정했다.
  - **머지 후 확인**: 병합 전
- **Evidence**:
  - **Commit**: c81378db7924f36e9731e0affdfebb6c05d5d0d7
  - **PR**: 로컬 통합
  - **Test/Log**: [검증 결과](tasks.md) · [실행 화면](artifacts/change-report.html#verified)
- **Consequences**: 최초 이전 시 기존 경기 행 갱신과 잠금이 필요하다.

### Plan Review Round 1/1

Status Done, Decision changes_requested. 독립 Codex Poincare 01a29701-e4fe-7843-bd6f-9be9ec621b5c, model inherit, reasoning high, onUnavailable inherit.
Reviewed Spec Hash 523ace034cf1be7988f5d1212c72e33b7d553fbe58769d9e79cb51102142cc6c
Reviewed Plan Hash c860e8f563029591b6936399bfe3756a1b0314536f2ba3e8977aeb0e3465a326

Evidence: 두 해시 대조, spec AC-4,6,7 및 plan 39~41·94~96·110~112 검토. 중복·재시작·보존 작업 후 번호, 페이지 및 계정별 거래 격리, 자정 전후 정산과 리플레이의 구체적인 기대값을 검증하도록 요청했다.
검증 계약 변경분은 1/1 제한으로 재검수하지 않는다. 운영 환경 부하와 구 버전 교체 전체 조합은 격리 검증 밖의 위험으로 남는다.

### 구현 검증

Russell 01a29703-f034-7283-a699-28956d7e9c1a (inherit/high/inherit). PG17 이전용 DB에서 0031 인덱스명 충돌 시 이력 31과 신규 열 0개. 해소 후 2회 모두 이력 32. 기존 2547~2549는 12.19 #1·#2, 12.20 #1. DB 재시작 뒤 12.20 #2가 정상 발급됐다. 원래 ID·누적 번호·시각·결과·리플레이 경로와 베팅·원장·업적·잔액·전적의 이전 전후 추출값이 동일했다.
기기 시간대 America/Los_Angeles에서 관리자 1번 검색으로 12.19 및 12.20의 1번만 조회했다. 별도 UI DB에서 실제 편성 2550은 12.21 #1. 현재 번호·취소 표시, 123,456,789P 잔액, 대기 중 모바일에서 영수증 503을 주입해 이전 경기 12.19 #2 표시를 확인했다. 외부 로그인이나 운영 DB 적용은 하지 않았다.

### Feature Review Round 1/1

Status Done, Decision changes_requested. 독립 Codex Pascal 01a2970f-735a-7752-bc5a-2543dccbe787 (model inherit, reasoning high, onUnavailable inherit).
Base ba9e7ed3671cc11cf87977ab9e39370f3af0429a
Pre-PR Reviewed Head c81378db7924f36e9731e0affdfebb6c05d5d0d7
Pre-PR Reviewed Tree 566a4106dda99fd93d7a961e843214336bf99d9a

Evidence: Git 대상 해시·문서 검토, git diff --check 및 단위 검사 80건 통과. P1 use-bets.ts:118~196에서 새 경기 개시 시 이전 요청이 조회 0회로 제거됐다. P1 sync.ts:170과 controller.ts:375~400,464~473에서 구형 응답의 필드 검증이 배포 호환성 확인보다 먼저 실행되어 재접속 6회 후에도 갱신이 없었다. P2 모바일 관리자와 홈, 데스크톱 내역과 경기 전환 후 미확인 티켓 증거를 추가한다.

### 검수 보완과 잔여 위험

e9172de에서 이전 경기라는 이유로 영수증 조회 전에 요청을 버리는 분기를 제거했다. 같은 계정의 원래 요청만 조회하며 이전 베팅을 새 경기에 전송하지 않는다. 1360px와 390px에서 오늘 #2 중 이전 경기 12.19 #2로 표시했고 영수증 503 후 정상화 시 각각 조회 3회·POST 0회, 저장 티켓 정리를 확인했다. 구형 중계의 전환 신호 유실 시 준비·current 대조를 먼저 수행한다. tests/race-landing.test.ts에 이전 빌드 응답과 31초 내 갱신 1회 확인을 추가했다. 누락된 화면을 포함한 [검증 화면 14장](artifacts/change-report.html#verified)을 보존한다.
pnpm lint, typecheck, build, test:auth·props·race·wallet·betting 및 git diff --check 재통과. 검수 1/1 한도로 변경분의 추가 독립 검수는 없으며 실배포 롤백은 모의 응답으로만 확인했다. 영수증 조회가 장기간 복구되지 않으면 중복 방지를 위해 해당 탭에서 새 베팅을 기다리게 된다.
