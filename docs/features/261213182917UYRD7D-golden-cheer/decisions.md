# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: golden-cheer 결정 (2026-12-13)`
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

질문은 첫 ADR 추가 시에도 보존되도록 D001 ADR 섹션 앞에 기록합니다. 실제 `## SC-01: 제목`(`###`도 허용)을 사용하고 D001 번호와 독립적으로 SC-02부터 이어갑니다. 아래 fenced 예시는 안내일 뿐 seed의 실제 OPEN 질문이 아닙니다. 실제 질문이 있을 때만 fence 밖으로 복사합니다. 두 언어 모두 필드명과 상태 값은 영문 그대로 유지합니다.

Status 값은 OPEN | RESOLVED | DELEGATED | DEFERRED입니다. OPEN은 Spec 결정 확인 완료를 막습니다. 모든 종결 기록의 Answer, Decision, Spec Refs에는 자리표시자가 아닌 구체적인 내용이 필요합니다. RESOLVED는 실제 사용자 답변과 그에 따른 결정을 기록합니다. DELEGATED는 사용자의 명시적 위임과 에이전트가 내린 선택·적용 범위를 기록합니다. DEFERRED는 사용자의 명시적 보류 합의, 제외 범위와 구체적인 후속 조치를 기록하고 Spec Refs로 해당 범위·인수 조건을 연결합니다. 침묵·기본값·시간 초과·리뷰 maxRounds 소진을 동의로 간주하지 않습니다.

질문 전에 사실을 조사하고 기존 답변을 재사용합니다. 제품·범위·인수 조건·호환성에 관한 독립적인 선택을 한 번에 clarificationPolicy.maxQuestionsPerRound개까지(설정 workflow.specClarification.maxQuestionsPerRound, 기본 3) 선택지·권고안·장단점과 함께 질문하고 필요한 답변을 기다린 뒤 종속 질문을 이어갑니다. 일상적인 구현 세부사항은 묻지 않습니다. 답변과 Spec 범위·인수 조건은 같은 턴에 반영합니다. 새 범위·동작의 중대한 변경은 관련 선택을 다시 열고 이전 답변을 이력으로 보존하며 Spec의 Clarification Status를 Pending으로 되돌립니다. 모든 기록이 유효한 종결 상태이고, 질문이 불필요한 이유나 결정 반영 내용을 실질적으로 설명하는 Spec의 Clarification Summary가 있을 때만 Complete로 바꿉니다.

```markdown
## SC-01: {제품 또는 범위 선택}

- **Status**: OPEN
- **Question**: {사용자 입력이 필요한 선택}
- **Options**: {대안과 각 장단점}
- **Recommendation**: {권고안과 이유}
- **Answer**: -
- **Decision**: -
- **Spec Refs**: -
```

---

[변경 비교](artifacts/change-report.html)

## SC-01: 가격

- **Status**: RESOLVED
- **Question**: 경기당 한 번인 황금 응원 가격은 얼마로 할까?
- **Options**: 10P는 출석 하루치, 5P는 부담이 작고 20P는 희소성이 높다.
- **Recommendation**: 기획안과 일일 출석액에 맞춰 10P를 제안한다.
- **Answer**: 사용자가 1번 A를 선택했다.
- **Decision**: 황금 응원 1회 10P, 계정당 경기별 성공 1회다. 일반 응원과 야유는 무료다.
- **Spec Refs**: AC-1·3, FR-1

## SC-02: 전송 조작

- **Status**: RESOLVED
- **Question**: 포인트를 쓰는 마지막 동작은 무엇으로 할까?
- **Options**: 별도 창에서 문구를 누르면 빠르며, 문구 선택 후 확인 버튼을 한 번 더 누르면 오발송을 줄인다.
- **Recommendation**: 가격과 대상을 명시한 별도 창에서 문구를 눌러 바로 전송한다.
- **Answer**: 사용자가 2번 A를 선택했다.
- **Decision**: 별도 창에서 비용과 대상을 먼저 보여 주고 문구를 선택하면 추가 확인 없이 전송한다.
- **Spec Refs**: AC-2, FR-1

## SC-03: 본인 즉시 표시와 관전자별 대기열

- **Status**: RESOLVED
- **Question**: 관중이 동시에 황금 응원을 보낼 때 화면 여유가 없는 경우에도 접수를 허용할까?
- **Options**: 기존에는 2초 이내에 자리가 없거나 종료 전 4초를 확보할 수 없으면 거절했다. 관전자별로 대기시키면 발신자는 즉시 반응을 보고 관전자별 표시 시각은 달라질 수 있다.
- **Recommendation**: 본인은 문구 선택 즉시 연출하고, 다른 화면은 서버가 승인한 응원만 순차 표시한다. 대기는 결과까지 이어 가고 다음 경기에서 비운다.
- **Answer**: 사용자가 앞서 선택한 짧은 대기 후 거절 방식을 재검토하고, 본인 즉시 표시와 클라이언트별 대기열, 결과 화면까지 표시하는 추천안을 채택했다.
- **Decision**: 공간과 남은 연출 시간은 접수 조건에서 제외한다. 실제 종료·탈락·공통 제한 등은 서버가 검증한다. 같은 전송은 한 번만 연출한다. 거절과 응답 유실을 구분한다. 인접 좌석 겹침 방지는 유지한다. 당시 선택한 3개·2개 상한은 이후 SC-04에서 변경했다.
- **Spec Refs**: AC-2~5·7~9, FR-1·2·4

## SC-04: 관중석 분산 및 구역별 황금 응원

- **Status**: RESOLVED
- **Question**: 기기별 상한을 관중석 구역별 한 개로 교체하고 초기 입장도 분산할까?
- **Options**: 기존 방식은 관중이 적을 때 중앙에 몰린다. 구역별 방식은 한쪽에 응원이 쏠리면 그 구역의 대기가 길어진다.
- **Recommendation**: 중앙 50%, 좌우 각 25%를 목표로 분산하고 구역별 한 건, 본인 우선, 좁은 화면에서만 공간에 맞춰 대기한다.
- **Answer**: 사용자가 좌·중·우마다 하나를 제안한 뒤 좌석 분산을 함께 적용하는 추천안으로 현재 Feature에 추가 구현하라고 요청했다.
- **Decision**: 첫 4석은 중앙·좌·우·중앙 순이다. 기존 관중의 좌석과 만석 본인 우선 규칙을 보존한다. 수신 시 구역을 고정하며 구역별 대기 중에는 표시 시간을 쓰지 않는다. 당초 기기별 상한은 폐지한다.
- **Spec Refs**: AC-4·5·8~10, FR-2, [비교 예시](artifacts/change-report.html)

## SC-05: 전용 문구

- **Status**: RESOLVED
- **Question**: 황금 응원에서 어떤 멘트를 사용할까?
- **Options**: 기존 일반 응원 네 가지를 유지하거나 황금 전용 문구로 분리한다.
- **Recommendation**: 구역별 말풍선에서 구분하기 쉬운 전용 멘트를 사용한다.
- **Answer**: 사용자가 예언·기적·기도·충격 네 가지 문구와 그림을 직접 지정했다. 이후 기도 문구를 “제발 한 번만 살려줘!!”로 변경했다.
- **Decision**: 문구·문장부호를 그대로 유지하고 대상 자리에는 레이서 이름을 적용한다.
- **Spec Refs**: AC-11, FR-1

## SC-06: 황금 응원 전용 효과음 선정

- **Status**: RESOLVED
- **Question**: [효과음 비교](artifacts/golden-sounds.html)에서 어떤 음원을 사용할까?
- **Options**: 1A~5B 중 한 개 또는 여러 개 선택. 일반 응원과 기존 합성음도 비교용으로 제공한다.
- **Recommendation**: 여러 종류를 선택하면 직전 음원을 제외하고 무작위로 재생한다. 표시·음소거·우승 우선 규칙은 유지한다.
- **Answer**: 사용자가 1A 골든 팡파르, 2A 에어혼, 5B 응원 북을 선택했다.
- **Decision**: 세 음원만 게임에 연결하고 직전 곡을 제외해 무작위로 재생한다. 동시 재생 방지와 우승 우선, 음량 설정을 유지한다. 비교 페이지에 포함된 동일 번호의 음원과 청취 레벨을 기준으로 한다.
- **Spec Refs**: AC-11, FR-2

## SC-07: 응원 말풍선의 크기

- **Status**: RESOLVED
- **Question**: 황금과 일반 응원의 상대적인 크기를 어떻게 조정할까?
- **Options**: 기존 1.5배 유지 또는 황금에 기존 일반 크기를 적용하고 무료 반응도 축소한다.
- **Recommendation**: 기존 일반 응원 본문 크기를 황금에 옮기고 무료 응원·야유는 약 15% 줄여 최소 11px을 지킨다.
- **Answer**: 사용자가 현재 일반 응원 크기를 황금 확성기에 적용하고 일반 응원을 더 줄이도록 요청했다.
- **Decision**: 두 단계로 축소한다. 사용자가 AC-12의 구체적인 크기 변경안을 승인했으며 긴 황금 문구는 줄바꿈한다. [크기 비교](artifacts/change-report.html#sizes)
- **Spec Refs**: AC-4, AC-12, FR-2

## D001: 계정별 접수와 관전자별 연출 분리 (2026-12-14)

- **Context**: 좌석이 가까운 동시 발신과 응답 유실에도 본인은 바로 확인하고 10P는 한 번만 소비해야 한다.
- **Constraints**: 공통 3초, 계정당 경기 1회, 기존 무료 반응 보존, 결과까지 연출, 개인정보 비공개.
- **Options**: 서버에서 표시 순번을 예약하면 서로 다른 시점·해상도의 충돌을 알 수 없다. 관전자별 대기열은 화면마다 실제 노출 시각이 다르다.
- **Decision**: 기존 반응과 지갑 트랜잭션으로 접수 사실을 확정한다. 최초 커밋만 방송하고 요청별 공개 식별값으로 발신 창의 중복을 제거한다. 화면별로 남은 노출 시간과 음향 상태를 관리한다.
- **Rationale**: 창별 혼잡이 다른 계정의 접수에 영향을 주지 않으며 응답 재시도 시 영속 반응으로 판정을 복원할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: AC-1~9를 데이터·접수·표시 로직·경기장 연결 순으로 검증한다.
  - **DONE 전 확정 시점**: 경합 및 강제 실패 검증과 창별 대기열 검증을 통과했다. 320px에서 연결선이 다른 말풍선 글자를 가려 위치 지정 방식을 변경하고 재촬영했다.
  - **머지 후 확인**: 통합 후 검증 대상이다.
- **Evidence**:
  - **Commit**: 460baec · 3538553 · 1890ff0 및 아래 경기장 연결 검증
  - **PR**: 로컬 통합 범위
  - **Test/Log**: [검증 기록](tasks.md) 및 아래 실제 브라우저 증거
- **Consequences**: 새 경기로 전환되면 표시하지 못한 대기는 폐기한다. 방송 누락은 과거 재생으로 복구하지 않는다.

## Plan Review Round 1/1 — 황금 확성기

- **Status**: Done
- **Reviewer**: Codex Halley · 01a270bc-5613-7c21-a69c-d66b728cb1bd · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: f0c477180b5aa27de6fcd7343800640753a0c369c44bf8b0d84278effe62a3f5
- **Reviewed Plan Hash**: 696700cd5ae132fc583ea3184a4e75b68d6d87fa62b1ab180fae0815516e554c
- **Evidence**: 두 정규화 해시 일치. 스펙 49·68·88~95행, 계획 39~41·97~99·110행에서 지연 방송, 부분 실패와 공통 제한의 판정 기준이 부족했다.
- **Remediation**: 동일 요청과 다른 탭 대조, 실패 세 지점별 롤백 및 재시도, 양방향 3초 경계를 검증 계약에 추가했다. 검수 상한 1회로 보완분은 독립 재검수하지 않아 구현 시 해당 검증이 남는다.

### T-261213182917UYRD7D-golden-cheer-01 검증

구현 작업자 Ohm · 01a270bd-afb0-7fe2-b35f-ebe425dc3b61. PostgreSQL 17.12 격리 환경에서 0010 보존·0011 강제 실패 원복·재실행·중복과 문구 제약 확인. 업적 DB 16, 수집 DB 8, test:wallet 38, 업적 API·표시·알림 11건 통과. v1·v2 호환, 111개와 10회 지급 확인. 변경 ESLint·typecheck·diff 통과.

### T-261213182917UYRD7D-golden-cheer-02 검증

구현 작업자 Archimedes · 01a270c2-1c73-70c3-a4ca-333915361c0b. race-cheers 13건, 격리 PG17 업적 21·지갑 12·베팅 24건 통과. 동시 접수, 공통 제한 양방향 경계, 세 지점 실패 및 재시도, 결과 방송과 공개 데이터 대조. ESLint·typecheck·diff 통과.

### T-261213182917UYRD7D-golden-cheer-03 검증

구현 작업자 Gibbs · 01a270c9-ca0f-72b1-9fd3-f08c090a659b. 고정 시계와 사각형 14건, ESLint·typecheck·diff 통과. 3+2·2+2+1, 선점·복원, 3999/4000ms, RESULT, 지연 SSE·다른 탭과 계정 전환 확인.

### 경기장 브라우저 검증

별도 PostgreSQL 17과 Next 프로덕션 빌드, 로컬 S3 대체 서버, 실경기 워커와 Chrome에서 생성 계정으로 검증했다. [문구 선택](artifacts/picker.png)을 닫으면 0건이었다. 가상 409 응답에서 20P 임시 표시가 30P로 복원되고 연출과 DB 신규 행이 0건이었다. 실제 HTTP 200을 브라우저에 전달하지 않자 [본인 표시](artifacts/self.png) 후 조회로 20P·원장 1건·반응 1건을 확인했다. 테스트용 SSE의 경기장 접속 메타데이터가 빠진 첫 시도에서 INVALID_AUDIENCE를 확인하고 실제 브라우저와 맞춰 재실행했다. 5계정 모두 성공했다. [1440px](artifacts/crowded.png) 3개, 390·[320px](artifacts/small.png) 2개가 표시됐고 좌표상 교차가 없었다. 음량·나팔음 신호는 자동 검사했으며 실물 스피커 청취는 하지 않았다.

### T-261213182917UYRD7D-golden-cheer-04 검증

구현 작업자 Bohr · 01a270cf-922c-7052-992f-6fb8b98e6af5. test:race 243+8, test:wallet 38, 변경 파일 ESLint, typecheck, diff와 전체 featureChecks 통과. 종료 약 2.6초 전 5건 접수, 비로그인 탑뷰 2건·데스크톱 3건 표시, [결과 화면](artifacts/result.png) 연출 지속과 신규 전송 차단, 홈 0건·동작 줄이기 폭죽 0건·다음 회차 잔여 0건 확인. 대상 탈락과 음향은 로직 테스트로 확인했다.

## Feature Review Round 1/1
- **Status**: Done
- **Reviewer**: Codex Averroes 01a270dd-d8ff-7181-9a6c-74d4ecc8b988 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: 9d90f305d76b42ce32fdb297b465991cbef8be67
- **Pre-PR Reviewed Head**: 919e97d8c7bd41efbfb0500f17816253c5cbf0d4
- **Pre-PR Reviewed Tree**: 626ec339c66300077a6ea65c48182491e5379469
- **Evidence**: 관련 108건과 diff 검사 통과. 우승 환호와 나팔음 충돌, 본인 확정 외형 누락, 320px 무료 반응 꼬리 방향 오류를 재현했다. 디자인 문서의 94종·110개가 카탈로그와 다르다.

### 검수 보완 및 잔여 위험

- 919e97d에서 검수한 4건을 e410034d43396fd7a4bde1cdbf6aa449fb80543e (tree 379ae06e79622c042b983e9e6402261f7fcbe44c)에서 반영했다. 우승 환호가 진행 중 나팔을 멈추고 뒤따르는 나팔을 차단한다. 낙관적 연출은 서버의 닉네임·아바타·칭호만 갱신하며 재생을 반복하지 않는다. 무료 반응 꼬리는 이동 후 좌석 위치로 계산한다. 공개 칭호 95종과 업적 111개로 디자인 문서를 맞췄다.
- 66건 집중 검사, 전체 검사 재실행 및 390px 실제 [무료와 황금 응원 동시 표시](artifacts/coexist.png)를 확인했다. 대상 탈락 시 열린 창의 전송이 차단됐고 잔액 30P·원장 및 황금 반응 0건을 유지했다. 재선택 후 무료 1건과 황금 2건이 동시에 보였다.
- 검수 상한 1회에 따라 변경된 대상은 재검수하지 않았다. 남은 검수 지적은 없다. 음향은 모의 오디오의 재생 순서로 확인했다. 가청 품질과 모든 기기의 배치는 별도 확인이 필요하다.

## D002: 관중석 구역과 응원 표시 순서 (2026-12-14)

- **Context**: 사용자가 변경 스펙을 승인했다. 초기 관중이 중앙에 몰리고 구역과 무관한 개수 제한이 있었다.
- **Constraints**: 기존 좌석 유지, 만석 본인 우선, 화면별 실제 표시 4초, 전송과 차감은 그대로 유지한다.
- **Options**: 화면 좌표에 따른 분할은 탑뷰나 추적 중 구역을 바꾼다. 수신 시 실제 좌석을 기준으로 고정하면 표시 위치와 순서를 따로 관리할 수 있다.
- **Decision**: 입장 순서를 분산하고 수신 당시 구역별 선두를 배치한다. 본인은 같은 구역에서 먼저 표시한다.
- **Rationale**: 한 구역이 혼잡해도 다른 구역의 표시가 막히지 않고 재배치 시 음향과 시간이 중복되지 않는다.
- **Trace**:
  - **DOING 시작 시점**: 중앙·좌·우·중앙 반복과 실제 좌석 조회를 연결한다.
  - **DONE 전 확정 시점**: 6계정에서 중앙 대기 중 좌우 표시, 본인 선점과 복원, 3개 폭에서 구역 중복 없음 확인.
  - **머지 후 확인**: 로컬 통합 이후 확인한다.
- **Evidence**:
  - **Commit**: ec12ed5 · b1511e9
  - **PR**: 로컬 통합 범위
  - **Test/Log**: 아래 05 검증과 tasks.md의 전체 검사 결과
- **Consequences**: 특정 구역에만 응원이 집중되면 해당 구역의 대기가 길어진다.

## Plan Review Round 1/1 — 구역별 응원

- **Status**: Done
- **Reviewer**: Codex Banach · 01a270e9-5af2-7500-a40b-5d263c9388a7 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 57ada0e71d9e6761989e2f970c0703441ab8245c27732d8bc346eaaa64e183c3
- **Reviewed Plan Hash**: 6fa203c09f07a47aea6377a5c711ab34c481758bc31509ac7860f68f677bc95c
- **Evidence**: 정규화 해시 일치. 계획 108·119행에서 기기 상한 제거와 구역 고정에 대한 구체적 기대값이 부족했다.
- **Remediation**: 05 행을 표 안으로 옮기고 모바일 3건과 퇴장·재배치·미상 구역 검증을 명시했다. 1회 상한으로 수정분은 재검수하지 않는다.

### T-261213182917UYRD7D-golden-cheer-05 검증

구현 작업자 Dirac · 01a270ea-8162-73d2-9963-e86435004f29. test:race 251+8건 및 전체 featureChecks, 업적 관련 41건, docs-audit 및 diff 통과. 격리 PG17·실경기 워커·Chrome 6계정에서 중앙 1·4·5 순으로 보내면 1만 표시됐다. 좌 2·우 3 추가 후 [세 구역 동시 표시](artifacts/three.png)를 확인했다. 좌측 본인 전송은 2를 보류하고 1·3을 유지했다. 30→20P 원장·반응 각 1건. [390px](artifacts/zones390.png)·[320px](artifacts/zones320.png)·탑뷰에서 세 구역이 겹치지 않았다. [2 재개와 중앙 4](artifacts/resumed.png) 후 중앙 5를 확인했다. 이전 04 증거의 기기별 상한은 변경 전 기록이다.

## Feature Review Round 1/1 — 관중석 분산

- **Status**: Done
- **Reviewer**: Codex Cicero 01a270f0-f0d7-78e0-9bb5-1cc987b81cf6 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: 9d90f305d76b42ce32fdb297b465991cbef8be67
- **Pre-PR Reviewed Head**: ec12ed5d5e8036d75589c1c3bf5581cf6bbfa1fc
- **Pre-PR Reviewed Tree**: 84f78ba5dcd403b8d77ba9e7912fd4f3b061e32f
- **Evidence**: 127건과 diff 검사 통과. 288×144에서 본인 대체 표시 줄로 전환 시 중앙도 멈추는 사례와 발신자 호버 이름표 중복을 합성 좌표로 재현했다. 문구 창 이름 조회 규칙이 운영 문서에 빠졌다.

### 구역별 응원 검수 보완 및 잔여 위험

- ec12ed5에서 검수한 세 건을 b1511e9fd153458f769a51a5e3474081c4ca37cf (tree 4be8fc8e6ed433ffc7b8f510f0bdbc7aabc00f43)에서 반영했다. 288×144 고정 좌표에서 본인만 별도 줄로 배치하고 기존 중앙의 남은 시간이 3500ms에서 2500ms로 줄어드는 회귀 검사를 추가했다. Chrome에서 실제 응원 중 CSS로 장면 높이를 144px, 본인 말풍선을 170px로 강제해 별도 줄과 다른 두 구역이 함께 보임을 확인했다.
- 마우스 호버 이름표가 황금 응원 중 숨고 종료 후 픽셀토끼로 복원됐다. 운영 문서에 문구 창의 4초 이름 갱신을 명시했다. 전체 검사와 공용 문서 검사를 재실행했다.
- 미해결 검수 지적은 없다. 1회 검수 상한에 따라 보완 후 대상은 독립 재검수하지 않았다. 별도 줄은 강제 크기에서 재현했으며 화면별 실제 가용 공간에 따라 표시 수는 달라질 수 있다.

## D003: 황금 전용 문구와 선정 음원 재생 (2026-12-14)

- **Context**: 사용자가 지정한 네 문구와 비교 청취한 세 소리를 황금 방송에 적용한다.
- **Constraints**: 일반 응원·야유, 기존 접수와 구역별 대기, 관중 설정은 유지한다.
- **Options**: 새 전송 코드와 DB 변경 또는 기존 긍정 코드에 황금 전용 표시 사전을 연결할 수 있다.
- **Decision**: 황금 여부와 기존 코드로 문구를 정하고 선정 파일에 비교 음량을 적용한다. 마지막으로 들린 소리는 다음 추첨에서 뺀다.
- **Rationale**: 발신·수신·복원에 같은 키를 사용하고 중복 재생과 불필요한 저장 형식 변경을 피한다.
- **Trace**:
  - **DOING 시작 시점**: AC-11의 네 문구와 1A·2A·5B를 대조한다.
  - **DONE 전 확정 시점**: 격리 Chrome 1440·390·320px, 승인·대기 복원, 관중 음향과 비교본 대조 통과
  - **머지 후 확인**: 로컬 통합 이후 확인한다.
- **Evidence**:
  - **Commit**: 57dd488
  - **PR**: 로컬 통합 범위
  - **Test/Log**: 아래 06 검증과 tasks.md 전체 검사표
- **Consequences**: 황금 문구를 해석하는 새 화면도 전용 사전을 사용한다.

## Plan Review Round 1/1 — 전용 문구와 효과음

- **Status**: Done
- **Reviewer**: Codex Fermat · 01a27244-1908-7b43-99b9-febaffabc406 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: approve
- **Reviewed Spec Hash**: 67d270606623aefe374e0df510bbd04b8822fd56a66b2ca0cef5c83c96e24d85
- **Reviewed Plan Hash**: 9f6c83bda24725fd484a9944aa7e5d3025b062524f7e7cc028cc7a767dc846f6
- **Evidence**: 두 문서 해시 대조, AC-11 전용 문구와 일반 8개 보존, 음원 SHA·gain, 실패·에코·우승 우선, 트랜잭션 원복, Chrome과 전체 회귀 범위 검토. 동시 표시 1회 검증도 06에 포함한다.

### T-261213182917UYRD7D-golden-cheer-06 검증

구현 작업자 Kierkegaard · 01a27245-3d10-74b1-95cf-3e891b40cb8b. 선정 비교본과 세 MP3의 바이트와 gain 일치, 테스트 256+워커 8·픽셀 효과 27 통과. 가짜 오디오에서 동시 3건 1회, 연속 중복 방지, 무음·실패·에코·복원·우승 우선 확인. 전체 검사표 재실행 통과(DB 개별 회귀는 앞선 기록 유지). 격리 Chrome 6계정 경기에서 미니카 대상 네 문구, 30→20P 원장과 반응 각각 1건, 중앙 1→4→5 순서와 좌우 독립 표시, 탑뷰와 1440·390·320px 겹침 없음 확인. 25명 데모에서 무음 해제 후 브라우저 AudioBufferSourceNode.start 관측 순서 5B→2A→1A→5B. [선택창](artifacts/sounds-options.png) · [세 구역](artifacts/sounds-desktop.png) · [모바일](artifacts/sounds-mobile.png).

## Feature Review Round 1/1 — 황금 효과음

- **Status**: Done
- **Reviewer**: Codex Epicurus 01a2724c-c730-7440-85f3-8cc026971ce5 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: 9d90f305d76b42ce32fdb297b465991cbef8be67
- **Pre-PR Reviewed Head**: 57dd488477ff7a334173ae7ceee8b7f069190b27
- **Pre-PR Reviewed Tree**: 59af594e0fb242c196e5e243d9fa66c9e5ee18d7
- **Evidence**: 01~06 변경 77파일과 AC-1~11·D001~003 검토, 180건 통과, 선정 3종 바이트와 gain 일치. P2 INVALID_ORIGIN 거절 시 대기 지속, P2 288×240 세 구역 점유 시 무료 응원 가림, P3 관중 자산 목록 누락. DB·Chrome은 기존 증거 검토.
- **Remediation**: 403 INVALID_ORIGIN은 거절로 확정해 임시 잔액·본인 방송을 취소한다. 일반 반응의 실제 최대 높이와 여백을 확보하고 자리가 부족한 황금 방송은 남은 시간을 보존한다. 디자인 시스템 자산표에 3종 규격을 보완했다.
- **Post-review Head**: a8388e1917fe7f71e04ac9b04aeab511996366f5
- **Post-review Tree**: 40f55f952349c047f31268fb858439862e886d4a
- **Verification**: 거절 복구와 288×240 충돌 회귀 2건 추가. 전체 빌드·검사표의 일반 테스트 재실행 통과. [격리 Chrome 320px 혼합 응원](artifacts/sounds-mixed.png) 황금 세 건과 무료 한 건의 사각형 겹침 0건.
- **Residual risks**: 미처리 지적 없음. 검수 1회 상한으로 수정된 대상은 독립 재검수하지 않았다. 320px에서 세 건이 동시에 뜨면 트랙 상당 부분을 가린다.

## Plan Review Round 1/1 — 응원 말풍선 크기

- **Status**: Done
- **Reviewer**: Codex Volta · 01a27258-a712-7b43-a406-04f888c54eea · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: approve
- **Reviewed Spec Hash**: 76156a45173f53b608818a06e52cd315cd55f1acdcef969f2a38955b918f7426
- **Reviewed Plan Hash**: ded41b3b77ce00a4f1ee18e2d72b2c113bb760b7ca7eafae5a6a0047df5ecb70
- **Evidence**: 두 해시 대조, AC-1~12와 FR-1~4, D001~003, 회귀 및 원복 범위, 07의 세 화면 너비·작성자 하한·면적 비교·혼잡 재배치 실측 계획 확인.

### 07 Chrome 말풍선 실측

6계정 경기 정면과 탑뷰에서 관전자 3명의 황금 응원과 일반 응원·야유를 전송했다. 본문은 실제 계산된 CSS 크기다. 각 말풍선의 복제본에서 레이서명을 수박으로 통일하고 위치별 가변 너비 제한을 초기화해 경계 상자의 가로×세로를 반올림했다. 면적 감소율은 100 × (1 − 변경 후 / 변경 전)이다. 말풍선별 면적으로 트랙 전체의 가림 비율과는 차이가 있다.

| 화면 폭 | 종류 | 본문 | 면적(px²) | 감소 |
|---|---|---|---|---|
| 1440 | 일반 | 15.072px → 12.717px | 6746 → 4594 | 31.9% |
| 1440 | 야유 | 15.072px → 12.717px | 7978 → 5445 | 31.7% |
| 1440 | 황금 | 22.608px → 15.072px | 37830 → 17088 | 54.8% |
| 390 | 일반 | 12.888px → 11px | 4748 → 3230 | 32.0% |
| 390 | 야유 | 12.888px → 11px | 5630 → 3831 | 32.0% |
| 390 | 황금 | 19.332px → 12.888px | 28463 → 12145 | 57.3% |
| 320 | 일반 | 12px → 11px | 3038 → 2806 | 7.6% |
| 320 | 야유 | 12px → 11px | 3627 → 3346 | 7.7% |
| 320 | 황금 | 18px → 12px | 21535 → 11125 | 48.3% |
| 320 탑뷰 | 일반 | 13px → 11px | 4570 → 3240 | 29.1% |
| 320 탑뷰 | 야유 | 13px → 11px | 5331 → 3780 | 29.1% |
| 320 탑뷰 | 황금 | 18px → 13px | 21535 → 16660 | 22.6% |

### T-261213182917UYRD7D-golden-cheer-07 검증

구현 작업자 Hubble · 01a27259-e496-7130-abad-e1917e3dc3f7. 자동 검사 및 전체 빌드·문서 검사 통과. 경주 261+워커 8, 픽셀 효과 27. [실제 비교](artifacts/change-report.html#verified)와 위 실측표에서 정면 세 너비와 탑뷰의 황금 본문이 기존 일반 크기와 일치하고 작성자 최소 11px을 확인했다. 황금 간 및 황금·무료 간 겹침 없음. 무료 반응끼리의 겹침은 기존 허용 규칙을 유지했다.

## Feature Review Round 1/1 — 응원 말풍선 크기

- **Status**: Done
- **Reviewer**: Codex Rawls 01a2725f-fa06-7af1-a862-eb249306321a · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: 9d90f305d76b42ce32fdb297b465991cbef8be67
- **Pre-PR Reviewed Head**: 5629e8d75ecfaf9e98d1585009d221d29502664e
- **Pre-PR Reviewed Tree**: b825c904146192c48c30546eedf4903fbceebdce
- **Evidence**: 01~07 전체 170건·비교본 SHA와 gain·Chrome 증거 확인. P2 358×144에서 무료 반응 한 건이 황금 세 번째 표시를 막음, P2 별도 줄의 왼쪽 화살표가 위를 가리킴, P3 다른 탭 사용 후 429 안내 잔류.
- **Remediation**: 무료 반응 너비·높이를 실측해 황금 그룹과 같은 공간에 배치할 수 있는지 판정한다. 본인 및 전체 별도 줄의 화면 밖 방향을 보존한다. 다른 탭 사용 확인 시 이전 거절 안내를 해제한다.
- **Post-review Head**: 76e4260e9277ddffeb27a0b5bf7fae42ae975ce3
- **Post-review Tree**: d270bf8723babe67bf15de86c131a2d447df509d
- **Verification**: 358×144 혼합 배치, 왼쪽 방향, 429 후 사용 확인 회귀 추가. 황금 28건 포함 경주 264+워커 8, lint·타입·빌드·기본 회귀·문서 검사 통과. 격리 Chrome 최초 재실행에서 INVALID_AUDIENCE 발생 후 테스트 관중이 연결을 계속 읽도록 하고 경기 중 입장해 확인했다. 위 표와 같은 수치와 황금·무료 간 충돌 0건을 확인하고 실제 화면을 교체했다.
- **Residual risks**: 미처리 지적 없음. 검수 1회 상한으로 수정된 대상은 독립 재검수하지 않았다. 무료 반응끼리는 여전히 겹칠 수 있다.
