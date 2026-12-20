# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: point-rankings 결정 (2026-12-20)`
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

[비교 시안](artifacts/change-report.html). src/shared/rankings.ts의 네 부문, src/entities/rankings/store.server.ts의 공개 집계와 20명 페이지, src/entities/betting/rules.ts의 무승부·환불 판정, 프로필의 rankingsPublic 단일 설정을 확인했다.

## SC-01: 포인트 공개 단위

- **Status**: RESOLVED
- **Question**: 기간 수익과 전체 보유 포인트의 공개를 분리하는가?
- **Options**: 두 항목 분리로 잔액 보호 또는 한 번에 공개하여 절차 단축
- **Recommendation**: 수익과 보유 포인트를 별도로 선택한다. 수익을 공개해도 지갑 규모를 숨길 수 있다.
- **Answer**: 사용자 AAA 중 A 선택 — 베팅 수익과 보유 포인트 공개를 각각 설정한다.
- **Decision**: 두 설정은 기본 꺼짐이다. 주간·월간 수익과 전체 보유 포인트를 따로 공개하며 통합 비공개가 우선한다.
- **Spec Refs**: AC-4, AC-5

## SC-02: 참여 경기 수

- **Status**: RESOLVED
- **Question**: 10경기 조건을 각 기간에 적용할지 통산으로 적용할지 결정한다.
- **Options**: 기간별 10경기는 꾸준한 참여를 반영하고 통산 10경기는 기간 초에 빠르게 순위가 생긴다.
- **Recommendation**: 주간·월간은 해당 기간 승패 10경기, 전체는 통산 승패 10경기다. 기존 적중률과 같고 무승부·환불은 제외한다.
- **Answer**: 사용자 AAA 중 A 선택 — 주간·월간은 해당 기간 승패 10경기, 전체는 통산 승패 10경기다.
- **Decision**: 유효 정산의 승리와 패배만 경기별 한 번 센다. 무승부·환불은 제외하고 미달 시 남은 횟수를 안내한다.
- **Spec Refs**: AC-2, AC-6

## SC-03: 기간 수익 공개 하한

- **Status**: RESOLVED
- **Question**: 수익이 없거나 손실인 회원도 공개 순위에 포함하는가?
- **Options**: 양수만 공개하면 손실 노출이 없고 전체 공개하면 자격을 채운 회원 모두 순위를 얻는다.
- **Recommendation**: 기간 수익은 양수만 공개하고 본인은 0P와 손실도 확인한다. 전체 보유 포인트는 0P도 허용한다.
- **Answer**: 사용자 AAA 중 A 선택 — 베팅 수익이 양수인 회원만 공개하고 본인은 손실도 확인한다.
- **Decision**: 주간·월간 0P와 음수는 공개 순위 및 인원에서 제외한다. 본인 기록은 표시하며 전체 보유액에는 양수 조건을 적용하지 않는다.
- **Spec Refs**: AC-5, AC-6

## D001: 금액별 동의와 조회 시점 집계 (2026-12-20)

- **Context**: 기존 랭킹 공개 기본값은 true이고 금액 공개 동의는 없었다.
- **Constraints**: 회원만 공개하며 지갑·미정산·순위가 일치해야 한다.
- **Options**: 별도 순위 스냅샷 저장 또는 기존 정산과 지갑에서 단일 조회
- **Decision**: 프로필에 기본 off 두 필드를 추가하고 단일 SQL에서 공개 후보와 본인을 분리한다.
- **Rationale**: 공개 철회와 베팅 정산 사이의 불일치를 줄이고 개인 손실을 노출하지 않는다.
- **Trace**:
  - **DOING 시작 시점**: 베팅 원금 차감과 지급을 확인하고 실제 정산으로 집계한다.
  - **DONE 전 확정 시점**: 단일 SQL로 공개·본인 집계, 미정산 원금을 별도 합산한다. 기존 회원 25명은 모두 미동의다.
  - **머지 후 확인**: 통합 전
- **Evidence**:
  - **Commit**: f0f25064078a03c2e31ea7805c474c2c50792477
  - **PR**: 로컬 통합
  - **Test/Log**: [검증 결과](tasks.md) · [실행 화면](artifacts/change-report.html#verified)
- **Consequences**: 별도 배치 없이 조회마다 실제 승패를 계산한다.

### Plan Review Round 1/1

Status Done, Decision changes_requested. 독립 Codex Laplace 01a291d3-7399-7c93-b38c-39771daa0fc4, model inherit, reasoning high, onUnavailable inherit.
Reviewed Spec Hash 5cabcc7f28cfcac5909265d4b75719aa4b710b6c7249d471e6962583f1623b6e
Reviewed Plan Hash 8aeb2168eef57aeff43981fc132bd5dbc106c519b61afbc85c4114066b8cfb18

Evidence: spec 43~50 및 plan 39~40·85~106 대조. 계정 교체 지연 응답과 저장 실패, 독립 금액·경기 수·숨긴 상위 회원, 일관된 동시 조회 검증 부족. 이력 롤백과 검사 범위는 적절함.
검수 보완 후 Plan 변경분은 1/1 한도로 재검수하지 않는다. 추가한 경합 및 UI 실패 검증이 실제 환경의 모든 타이밍을 포괄하지 못할 위험이 남는다.

### 구현 검증

Goodall 01a291d5-7070-7a71-a04e-1cf3c090f3e3 (inherit, high, inherit). PostgreSQL 17에서 0030 두 번째 열 충돌 시 첫 열이 없고 이력 30 유지, 해소 후 두 차례 모두 31. 실제 브라우저에서 22위 페이지 이동, 공동 순위, 390px 금액 줄바꿈 보정 후 재확인. 저장 거절 시 기존 true 유지, 정상 철회 시 공개 24→23, 계정 전환 뒤 지연 응답에서 새 회원 −20P만 확인, 조회 500 뒤 금액 숨김. 가상 세션과 테스트 전적 사용. 외부 Google 인증과 운영 배포 제외.

### Feature Review Round 1/1

Status Done, Decision changes_requested. 독립 Codex Franklin 01a291e2-3100-7880-951d-57faee097072 (model inherit, reasoning high, onUnavailable inherit).
Base ba9e7ed3671cc11cf87977ab9e39370f3af0429a
Pre-PR Reviewed Head f0f25064078a03c2e31ea7805c474c2c50792477
Pre-PR Reviewed Tree 984a3871362a09f1ddda85f8efc9755b394ab2ba

Evidence: 대상 커밋과 트리·조상 확인, git diff --check 통과 및 SDD·SQL·UI·캡처 6장·검사 기록 검토. P1 src/entities/rankings/store.server.ts:28~43에서 페이지 사이 10번째 승패 정산 시 이전 기준과 최신 잔액 혼용. P2 src/features/rankings/user-rankings.tsx:292~295에서 활성 탭 재선택 시 갱신 누락. P2 docs/designs/design-system.md:106,268 네 부문 및 단일 스위치 설명 갱신 필요. P3 docs/features/README.md:10은 포인트 랭킹을 예정으로 기술한다. README 수정 요청이 없어 보호 규칙에 따라 해당 경로는 변경을 보류한다.

### Feature 검수 반영

5abb2ed에서 전체 보유액과 통산 정산을 페이지마다 같은 최신 DB 스냅샷에서 읽고, 공개 결과가 같으면 시각만으로 페이지를 무효화하지 않는다. 신규 DB의 9→10번째 승패 테스트로 순위 변경 409와 새 1위 진입 확인. 활성 포인트 탭 클릭·Enter 각 1회 GET을 확인했다. 디자인 문서와 공개 API 문서를 동기화했다. 검수 대상 이후 변경은 1/1 상한으로 독립 재검수 없이 반영되며 이 변경분의 회귀 위험과 보호된 README 차이가 남는다. pnpm lint, typecheck, build와 랭킹 14건 및 브라우저 시나리오 재통과, docs-audit --enforce 통과.

### 추가 요청 · 참여 안내
승패 10경기 조건은 적중률과 포인트에만 적용한다. 두 부문에만 “승패가 결정된 경기가 10경기 이상이어야 랭킹에 표시돼요.”를 공통 표시하고 계산식은 제거한다. 기존 AC-1·6의 지표, 금액·미달 사유와 공개 조건은 유지한다. 화면 문구 변경으로 영구 테스트 추가 없이 다섯 부문 세 기간을 브라우저에서 확인한다.

1830e23 · Ramanujan 01a291f5-a26c-7b52-be20-f0f0b08cbda3 (inherit/high/inherit). 문구와 디자인 문서만 수정했다. 검수 1/1 이후의 변경으로 집계는 유지하고 브라우저 15조합을 직접 확인했다.
