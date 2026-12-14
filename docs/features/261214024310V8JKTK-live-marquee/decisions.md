# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: live-marquee 결정 (2026-12-14)`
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

[전광판 변경 전후 비교](artifacts/change-report.html)

## SC-01: 판매 단위

- **Status**: RESOLVED
- **Question**: 한 건의 가격과 시간을 어떻게 정할까?
- **Options**: 50P·60초는 PRD 기준이고 30P·30초는 진입 부담이 작다. 100P·120초는 노출이 길지만 대기 시간이 늘어난다.
- **Recommendation**: 50P·60초 고정으로 첫 운영을 단순화한다.
- **Answer**: 30P로 30초 노출을 선택했다.
- **Decision**: 한 건당 30P·30초로 고정한다.
- **Spec Refs**: AC-1·2, FR-1

## SC-02: 전체 대기열과 계정별 연속 예약

- **Status**: RESOLVED
- **Question**: 전체 대기열의 상한 없이 신청 전 예상 순번을 안내할 때 한 계정도 여러 건을 예약할 수 있는가?
- **Options**: 계정별 무제한은 잔액 내 여러 건을 연속 노출할 수 있다. 대기 1건은 장시간 선점을 줄인다.
- **Recommendation**: 개별 주문 30P씩 접수하고 계정별 상한도 두지 않는다.
- **Answer**: 계정별로도 무제한이며 잔액이 허용하는 만큼 30P씩 신청하고 접수순으로 연속 노출할 수 있다.
- **Decision**: 전체·계정별 대기 건수 상한을 두지 않는다. 신청 전 예상 순번과 대기 시간을 보여주고, 같은 계정의 연속 주문도 각각 30초 단위로 관리한다.
- **Spec Refs**: AC-1·2·3·7, FR-1·2

## SC-03: 전체 송출 중단

- **Status**: RESOLVED
- **Question**: 서비스 전체가 중단되면 남은 시간을 어떻게 할까?
- **Options**: 잔여 시간 재개는 구매 시간을 보존한다. 남은 비율 환급은 뒤 순번 지연을 줄이지만 노출이 단축된다.
- **Recommendation**: 남은 시간과 순서를 보존하고 복구 후 이어서 표시한다.
- **Answer**: 사용자가 남은 시간부터 이어서 송출하고 대기 순번을 유지하도록 선택했다.
- **Decision**: 전체 송출 중단 동안 시간을 멈추고 복구 시 남은 구간을 먼저 마친다. 개인 접속 종료와 시점 전환은 정상 송출에 포함한다.
- **Spec Refs**: AC-4·5·6, FR-2·3

## SC-04: 대기 건 취소

- **Status**: RESOLVED
- **Question**: 접수 후 대기 중인 광고를 취소할 수 있는가?
- **Options**: 시작 전 취소와 전액 환급은 긴 대기에 유연하다. 취소 불가는 예상 시작 시각의 변동을 줄인다.
- **Recommendation**: 시작 전 건별 취소와 30P 전액 환급을 허용하고 시작 후에는 취소할 수 없게 한다.
- **Answer**: 시작 전까지 건별 취소하고 30P 전액 환급하며 앞 광고 취소 시 뒤 순번을 당긴다.
- **Decision**: 본인의 대기 주문만 개별 취소할 수 있다. 취소와 30P 환급을 한 번만 처리하고 후속 대기의 상대 순서를 유지한다. 송출이 시작되면 환급하지 않는다.
- **Spec Refs**: AC-3·5·6·7·8, FR-1·3

## SC-05: 직접 입력 범위

- **Status**: RESOLVED
- **Question**: 어떤 문구를 입력할 수 있는가?
- **Options**: 한 줄 20자는 가독성에 유리하고 40자는 더 많은 내용을 담지만 순차 표시가 필요하다.
- **Recommendation**: 공백 포함 20자 한 줄, 링크·연락처 제한.
- **Answer**: 공백 포함 한 줄 20자를 선택했다.
- **Decision**: 공백 포함 1~20자로 제한하고 줄바꿈·링크·연락처·유해 문구를 거절한다.
- **Spec Refs**: AC-1·9, FR-1·4

## SC-06: GPT 검토 호출 한도

- **Status**: RESOLVED
- **Question**: 신규 검토 횟수를 계정별로만 제한할까?
- **Options**: 서비스 전체 상한은 총 호출량을 제한하지만 한 계정의 사용량이 다른 신청에 영향을 준다. 계정별 제한만 두면 다른 이용자의 신청은 유지되며 전체 비용은 활성 계정 수에 따라 늘어난다.
- **Recommendation**: 계정당 최근 60초 3회, 한국 시간 하루 10회만 적용하고 전체 호출량은 관찰한다.
- **Answer**: 사용자가 전체 제한 필요성에 의문을 제기하며 계정당 분 3회·일 10회를 제안했다.
- **Decision**: 제안한 계정별 기준을 적용한다. 서비스 공통 차단은 두지 않는다. 거절된 GPT 호출도 포함한다. 실제 호출 없이 처리된 요청은 제외한다.
- **Spec Refs**: AC-10·11·13, FR-4

## SC-07: 검토가 불가능한 경우

- **Status**: RESOLVED
- **Question**: 검토 지연·장애나 한도 도달 시 어떻게 할까?
- **Options**: 즉시 미접수는 예기치 않은 차감을 방지하며 자동 재검토는 별도 대기가 필요하다.
- **Recommendation**: 제출을 보류하지 않고 미접수로 알린다. 포인트 차감 없이 사용자가 다시 신청한다.
- **Answer**: 차감과 예약 없이 사유를 알리고 직접 재신청하도록 선택했다.
- **Decision**: 한도 초과·설정 누락·장애 시 신규 검토가 필요한 신청은 미접수 처리한다. 복구 뒤 자동 결제나 예약은 없다.
- **Spec Refs**: AC-2·10·11, FR-4

## SC-08: 게임 내 도발과 유해 표현의 구분

- **Status**: RESOLVED
- **Question**: 직접 입력한 전광판 응원 중 무엇을 허용하고 차단할까?
- **Options**: 모든 거친 표현을 차단하면 경기 중 장난까지 막힐 수 있다. 대상과 문맥을 판정하면 레이서 도발과 사람에 대한 공격을 구분할 수 있다.
- **Recommendation**: 게임 속 도발과 자기풍자는 허용하고 실제 사람을 겨냥한 공격과 공개 전광판에 부적절한 표현을 제한한다.
- **Answer**: 사용자가 제안한 허용·차단 범주, 서버 선검사와 GPT 문맥 판정, 동일 문구 반복 구매 허용을 A로 선택했다.
- **Decision**: FR-4의 판정표를 적용한다. 정상적인 같은 문구의 독립 주문은 허용하고 한 메시지의 무의미한 문자 도배는 거절한다. 거절 사유를 알려 주며 거절 건은 차감·예약·공개하지 않는다.
- **Spec Refs**: AC-9~13, FR-1·4, [문구 예시](artifacts/change-report.html#policy-examples)

## SC-09: 경기장 진입과 칭호 안내

- **Status**: RESOLVED
- **Question**: 경기장에 광고를 어디에 두고 어떤 칭호 정보를 숨길까?
- **Options**: 조건 카드만 빼면 장착 칭호를 보여줄 수 있다. 칭호를 모두 숨기면 기존 공개 정보가 달라진다.
- **Recommendation**: 하단 응원 옆에 광고 탭을 두고 획득 안내만 없앤다.
- **Answer**: 사용자는 응원 / 전광판 광고 탭을 요청했고 처음에는 광고 쪽에서 방송국 사장 조건을 빼 달라고 했다. 이후 상점에서는 계속 표시하도록 범위를 명시했다.
- **Decision**: 경기장과 상점에서 동일한 신청·취소 화면을 재사용한다. 상점에는 기존 조건 카드를 유지하고 경기장에는 표시하지 않는다. 장착한 칭호와 업적 지급은 유지한다.
- **Spec Refs**: AC-1·6·14, FR-5, [하단 비교](artifacts/change-report.html#arena-tabs)

## SC-10: AI 검토와 호출 제한 안내

- **Status**: RESOLVED
- **Question**: 신청 안내와 한도 메시지를 언제 어떻게 보여줄까?
- **Options**: 정책 상시 표시는 규칙을 미리 알 수 있으나 신청 화면이 길어진다. 제한 시에만 안내하면 필요한 시점에 재시도 방법을 알 수 있다.
- **Recommendation**: 두 화면에 AI 검토와 공개 범위만 상시 알리고 제한 사유는 실제 신청 결과에 맞춘다.
- **Answer**: 사용자가 AI 안내 문장을 직접 지정하고 60초·하루·24시간 상시 안내를 제거하며 제한 시 초 단위 또는 오늘 불가 문구를 요청했다.
- **Decision**: AC-15 문구를 적용한다. 기존 호출·승인 정책은 유지하고 겹치는 제한은 자정 전 일일 사유부터 안내한다.
- **Spec Refs**: AC-9·10·13·15, FR-4·5, [안내 예시](artifacts/change-report.html#arena-tabs)

## SC-11: 기본 전광판

- **Status**: RESOLVED
- **Question**: 광고가 없을 때 어떤 간판을 보여줄까?
- **Options**: 작은 ARENA 간판 복원 또는 새 전광판에 기본 문구 유지
- **Recommendation**: 광고와 기본 문구가 같은 간판을 공유해 크기 변화를 없앤다.
- **Answer**: 사용자가 기존 그래픽 제거와 “Treadmill Arena” 기본 노출을 지정했다.
- **Decision**: 광고가 없을 때 같은 보드에서 이름표 없이 기본 문구만 표시한다.
- **Spec Refs**: AC-3·16, FR-2

## SC-12: 반복·오타·응원과 명시적인 반려 기준

- **Status**: RESOLVED
- **Question**: 반복과 자모, 오타, 학교명·이름을 이유로 거절할까?
- **Options**: 기존 추정 규칙은 정상 응원도 거절한다. 명시된 내용만 판단하면 의도가 불분명한 표현은 허용된다.
- **Recommendation**: 선검사와 AI 모두 추정 사유를 제거하고 직접적인 금지 표현만 구분한다.
- **Answer**: 사용자가 네 가지 허용 문구와 반려 방향 46~50을 제시했다. 반복 기호, 오타, 이름 응원은 허용한다.
- **Decision**: SC-08의 우회·도배 및 개인정보 추정 범위를 대체한다. SC-05 길이는 유지한다. 실제 검토 대상에만 메시지별 사유를 안내한다.
- **Spec Refs**: AC-9·12·17, FR-4, [시안](artifacts/change-report.html#default-board)

## SC-13: 송출 시작 효과음

- **Status**: RESOLVED
- **Question**: 전광판에 광고가 나타날 때 어떤 소리를 쓸까?
- **Options**: 아케이드 알림 A, 네온 점등 B, 경기장 팡파르 C, 코인 투입 D 각 두 후보.
- **Recommendation**: 반복 피로가 낮은 A 또는 B를 제안했다.
- **Answer**: 사용자가 “전광판 효과음 선택 — C2”로 지정했다.
- **Decision**: ElevenLabs의 C2 원본을 사용한다. 재생 시점과 무음 처리 제안은 [비교 보고서](artifacts/change-report.html)에서 확인한다. 원본 SHA-256은 5a18b8db2351acd2d2b7555c82a015b0023a76df5a209a9c4ffd2e0d551a5170이다.
- **Spec Refs**: AC-18, FR-2

## D001: 광고 시간과 주문의 단일 기준 (2026-12-14)

- **Context**: 경기 상태가 바뀌어도 송출과 대기 순서가 이어져야 한다.
- **Constraints**: 승인 건당 30P, 30초, 시작 전 전액 환급과 중단 복구가 필요하다.
- **Options**: 경기 시각에 종속하거나 별도 DB 상태와 워커를 둔다.
- **Decision**: 전광판 상태 행으로 주문과 시각 전이를 직렬화하고 원장과 완료 활동을 원자적으로 처리한다.
- **Rationale**: 접수·취소·복구에 같은 경계를 쓰므로 중복 처리를 막고 경기 외 시간도 계산한다.
- **Trace**:
  - **DOING 시작 시점**: 전광판 상태 행으로 주문과 시각 전이를 직렬화하고 원장과 완료 활동을 원자적으로 처리한다.
  - **DONE 전 확정 시점**: 2999·3000·3001ms 경계 및 두 워커의 10회 달성 단일 지급 확인
  - **머지 후 확인**: 로컬 병합 후 확인한다.
- **Evidence**:
  - **Commit**: dbeda20
  - **PR**: 로컬 통합 범위
  - **Test/Log**: 아래 01 격리 DB 검사
- **Consequences**: 공통 잠금은 짧게 유지한다. 마지막 진행 저장과 장애 감지 사이 오차를 확인한다.

## D002: 문구 검토와 결제의 분리 (2026-12-14)

- **Context**: 외부 검토는 지연되거나 실패하고 요청이 겹칠 수 있다.
- **Constraints**: 검토 전 무차감, 계정별 호출 한도와 승인 캐시, 공개 정보 최소화가 필요하다.
- **Options**: 외부 요청 동안 트랜잭션 유지 또는 검토 점유 후 잠금 해제와 승인 후 재확정이 가능하다.
- **Decision**: 계정별 검토 점유와 호출을 먼저 기록하고 외부 판정 뒤 주문 자격을 다시 확인한다.
- **Rationale**: 느린 검토가 송출·원장 잠금을 잡지 않으며 인증된 독립 주문과 중복 요청을 구분할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: 계정별 검토 점유와 호출을 먼저 기록하고 외부 판정 뒤 주문 자격을 다시 확인한다.
  - **DONE 전 확정 시점**: 점유 만료와 지연 무효, 24시간과 분·일 경계, 주문 재검증 확인
  - **머지 후 확인**: 로컬 병합 후 확인한다.
- **Evidence**:
  - **Commit**: ccae02a
  - **PR**: 로컬 통합 범위
  - **Test/Log**: 아래 02 검증
- **Consequences**: 외부 검토 중 순번이 바뀔 수 있어 실제 접수 결과를 다시 안내한다.

## Plan Review Round 1/1 — 시간제 전광판

- **Status**: Done
- **Reviewer**: Codex Kuhn · 01a27280-96a4-7f82-9279-5f23575e1c31 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: b7b6143b70c83d64eb5c6d0fa75e3b39c2fc1e3dc645092bbaec7cb865a9a2a8
- **Reviewed Plan Hash**: 48e13635e7adcd7864bd10c455a74408c6afc8cc9f4bceab06e8e5d952346d10
- **Evidence**: 원문 해시 일치. AC-12 실제 판정 정책 대조, AC-10·13 다중 인스턴스·지연 응답·캐시와 한도 경계, AC-5·8 장애 임계치와 중단 중 취소 검증 보완 요청.
- **Remediation**: Verification Contract에 각 독립 검증 절차를 추가했다. 1회 상한에 따라 변경 후 계획은 독립 재검수하지 않았다. 실제 유료 모델 정확도는 검증 범위에서 제외했다.

### T-261214024310V8JKTK-live-marquee-01 검증

구현 작업자 Raman · 01a27281-ed89-7ed0-bf38-a117b8a2400c. 0012 생성과 재생성 변경 없음, build:race·test:wallet 39·시계/업적 집중 15·타입·ESLint·diff 통과. 담당자 임시 PostgreSQL 17에서 0011 이후 0012 끝에 오류 주입 시 기존 열과 이력 12개 보존, 정상 적용·재적용 후 이력 13개 유지. 신규 marquee-db 7건(취소로 100→70초, 재시작·중단 중 취소, 실패 원복과 9·10·11회 지급), 기존 업적 21·지갑 12·상점 8건 통과.

### T-261214024310V8JKTK-live-marquee-02 검증

구현 작업자 Godel · 01a2728b-91ed-7ef1-b71b-7de61b7e2da8. API·검토 비DB 10건, 타입·변경 파일 ESLint·diff 통과. 담당자 격리 PostgreSQL의 marquee-review-db 7건 통과. 다중 연결·재시작·취소와 호출 집계, 3/4·10/11 경계, 자정·캐시 고정 만료·점유 만료·잔액/세션 변경에서 중복 차감과 검토 없음. 외부 요청 본문과 모의 응답을 사용했다. 실제 GPT 판정 정확도는 미검증이다.

### T-261214024310V8JKTK-live-marquee-03 검증

구현 작업자 Arendt · 01a27295-6ac1-7180-96f1-514423fe319d. 전광판 단위 20건, 경기 268건 및 워커 8건, 전체 빌드와 공용 문서 검사 통과. [Chrome 검증 화면](artifacts/change-report.html#verified)에서 /shop 320·390·1440px, 게스트 /arena에 20자 문구와 칭호 표시를 확인했다. 실제 30초씩 2건 연속 재생, 중간 새로고침 및 기본 간판 복원, 150P에서 3건 구매 후 1건 취소로 90P와 원장 4행, 검토 2회, 화면 오류 0건. 격리 PostgreSQL·테스트 로그인·로컬 저장소와 모의 OpenAI 응답을 사용했다. HTTP 409·422·503·429에서 차감이 없고 한도 중 승인 재사용은 성공했다. 실제 모델 판정과 비용은 미검증.

## Feature Review Round 1/1 — 시간제 전광판

- **Status**: Done
- **Reviewer**: Codex Feynman 01a272a1-dbbd-7583-96d9-5e159ada3310 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: bc73119b60aa81e9b771ac9a6c3e456e1bc737b7
- **Pre-PR Reviewed Head**: 84500865f454c2e897675511ce7022adbd228a61
- **Pre-PR Reviewed Tree**: 1be59b8a2a7afa64ceb61dc253204b2da8b03e59
- **Evidence**: 필수 문서 8개, 변경 파일 67개, 해시 일치 및 독립 비DB 94건·git diff --check 통과. P1 동일 검토에 합류한 신청 키 유실로 거절·실패 뒤 중복 호출 가능. P2 대기 취소 환급 후 잔액 업적 누락. 격리 DB와 Chrome은 기존 검증 증거 확인, 실제 GPT 미검증.
- **Remediation**: P1은 0013의 marquee_review_join에 계정별 합류 신청 키와 원 호출을 연결했다. 판정 거절·장애 뒤 재전송 및 결제 직전 키 일치를 확인하며 합류는 외부 검토 횟수에 포함하지 않는다. P2는 환급 원장과 같은 트랜잭션에서 1회 refund 활동을 기록한다.
- **Post-review Head**: 26f2257c96609b24dc3c8ca6330e03e03f3b6c3e
- **Post-review Tree**: cac70006232e3f8349725063ff41f176bc1b6c81
- **Verification**: 격리 PG17 검토 9건·주문 8건 통과. 거절 및 장애 후 재전송 각 1호출, 취소 2회에도 1000P 업적 1회. 0013 실패 후 기존 스키마와 이력 13행 유지, 재시도 및 재실행 후 14행. 전체 검사·빌드·문서 검사·모의 HTTP 재통과.
- **Residual risks**: 두 건 모두 보완했다. 1회 상한으로 변경된 대상은 독립 재검수하지 않았다. 실제 외부 모델 판정은 미검증이다.

### 추가 작업 전 검증

사용자가 제공한 설정으로 격리된 Chrome에서 실제 gpt-6-luna에 정상 문구 1건을 전송했다. HTTP 200, 검토 1건, 330P → 300P, 관전자 간판 표시를 확인했다. 유해 표현 분류 정확도는 별도 평가하지 않았다.

### 추가 범위 승인

사용자가 A로 AC-14·15 및 하단 탭 시안을 승인했다. 04에서 기존 상점 조건 카드를 보존하고 경기장에서는 숨긴다.

## Plan Review Round 1/1 — 하단 탭과 검토 안내

- **Status**: Done
- **Reviewer**: Codex Hypatia · 01a272b0-c3a3-7790-98c0-160bb74aeb8e · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 9b68c79c975d6042dba3eb26be2ba922deeeb822910af015546ea4412bbc94d6
- **Reviewed Plan Hash**: 27b9667119d46eb5195d80f30d32bd8f217621ce1b2954693271a5e621e4fbc7
- **Evidence**: 두 해시 일치. plan.md 110·125·139의 계약 범위와 미확정 신청·탭·자정 경계 검증 보완 요청.
- **Remediation**: AC-14·15 및 FR-5를 포함하고 탭 전환별 요청 수, DB 행 수, 생존 대상과 초 단위 고정 시각 검증 기준을 기록했다. 1회 상한으로 보완 후 별도 재검수는 생략했다.

### T-261214024310V8JKTK-live-marquee-04 검증

구현 작업자 Leibniz · 01a272b2-1776-71b2-99b5-db077a17c9c3. [구현 화면](artifacts/change-report.html#verified-tabs). Chrome 1440·390·320px 키보드·터치 전환과 게스트 확인. BETTING 입력·탭 이동 POST 0회. 응답 지연 중 왕복 후 POST·검토·원장·주문 각 1건, 같은 문구 재구매 시 추가 검토 0회. 취소 후 120P로 복원되어 지갑과 일치. RACING에서 선택한 달걀 및 광고 입력 보존. 상점에만 조건 카드 표시, 양쪽 상시 한도 문단 없음. 모의 429 일일→초→해제 후 재신청 0회, 격리 PG17 검토 10건, 전광판 비DB 22건, 경기·워커 276건 및 전체 검사 통과. 실제 API를 추가 호출하지 않았다.

## Feature Review Round 1/1 — 하단 탭 추가 후 전체 범위

- **Status**: Done
- **Reviewer**: Codex Kepler 01a272be-1244-7d30-8409-d8db6483f0fe · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: bc73119b60aa81e9b771ac9a6c3e456e1bc737b7
- **Pre-PR Reviewed Head**: 691fe06aca8c9d42aa5a70fbc28b77ecb135f4c4
- **Pre-PR Reviewed Tree**: 4926b87f143465d38fdfa7d175a331413e40c699
- **Evidence**: 작업 01~04, 변경 파일 78개, 대상 일치. 독립 비DB 88건·diff 검사 통과. P1 편성 대기·취소 시 진행 중인 송출이 화면에서 누락됨. P2 응답 유실 뒤 목록이 확정 주문을 받아도 지갑과 미확정 표시가 남음. DB·Chrome은 기존 증거 확인.
- **Remediation**: P1 편성 대기와 경기 취소 상태에서 기존 SSE 광고와 서버 시각을 그대로 쓰는 픽셀 간판을 표시한다. P2 주문 목록에 계정·신청 키·문구가 일치하는 주문이 들어오면 미확정 표시를 해제하고 지갑을 다시 조회한다.
- **Post-review Head**: 8db5a4e12f5e1ad7c551444d6d2aaba67335a42e
- **Post-review Tree**: 2b4f9dd36c82965a7e83770c3f111ab56addd574
- **Verification**: lint·typecheck·build·인증·레이서·경기·워커·지갑·베팅·업적·문서 검사 통과. 전광판 비DB 23건 통과. 격리 Chrome에서 서버 결제 후 주문 응답과 상태 조회를 차단했다. 목록만으로 120P 잔액과 1건의 검토·원장·주문, 미확정 해제를 확인했다. 실제 테스트 송출을 유지하며 경기 조회를 모의한 [취소](artifacts/standby-CANCELLED.png)와 [대기](artifacts/standby-WAITING.png) 양쪽에서 문구가 보였다.
- **Residual risks**: 발견한 두 건을 보완했다. 검수 1회 상한으로 보완 후 독립 재검수는 생략했다. 실제 모델의 유해 문구 분류 정확도는 평가하지 않았다.

### 기본 전광판과 검토 범위 승인

사용자가 A로 AC-16·17 및 기본 전광판 전환 시안을 승인했다.

## Plan Review Round 1/1 — 기본 간판과 판정 기준

- **Status**: Done
- **Reviewer**: Codex Laplace · 01a272e2-b774-7583-9ff0-6bc7644a5af3 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 15690f37bf7c54c5508bc7206d53b2abfcaa780ccf40ed25311f4618121f5c2b
- **Reviewed Plan Hash**: 3de0a2f2ede26359e4f188386aaf1bf4bdb695e2c55f9f2f51a20174a07e20d9
- **Evidence**: 두 해시 일치. AC-16 기본 상태에서 잔액과 업적 불변, AC-10·17 입력 거절과 외부 판정 거절의 비용 구분 요청.
- **Remediation**: 진행도 9회와 잔액 불변, 선검사 0회와 외부 판정 1회 비교를 추가했다. 검수 1회 상한에 따라 보완분은 별도 재검수하지 않았다.

### T-261214024310V8JKTK-live-marquee-05 검증

구현 작업자 Boole · 01a272e4-16d9-76f2-8f7b-67efa5ecca37. [기본 전광판과 광고](artifacts/change-report.html#board-result). 1440·390·320px Chrome에서 기본 문구·광고·재접속·30초 종료와 홈, 모의 대기·취소를 확인했다. 허용 예시 4건 미리보기에서 호출·주문·원장 0건, 150P 유지. 반복 웃음 광고 1건은 모의 검토 1회, 120P. 비DB 26건·PG17 21건 및 전체 검사 통과. 46·49 원문과 50 동일 길이 대체 입력은 길이 우선, 47 전화번호와 48 메신저 구분을 확인했다. 학교명·이름 원문은 로컬 예시로 검증하고 공통 AI 지침에는 동등한 가상 응원을 넣었다. 새 정책의 실제 유료 판정 정확도는 미검증이다.

## Feature Review Round 1/1 — 기본 전광판 변경 후 전체 범위

- **Status**: Done
- **Reviewer**: Codex Avicenna 01a272ec-7ba6-7130-86da-af37e2dc297f · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: bc73119b60aa81e9b771ac9a6c3e456e1bc737b7
- **Pre-PR Reviewed Head**: 1671042c7a7cbf52f99fd14013bd8d08c9b2bce5
- **Pre-PR Reviewed Tree**: ce0f1226521eccae984359d619653ee79caa622e
- **Evidence**: 필수 문서 8개와 전체 84개 변경 파일 및 독립 비DB 92건 검증. 연속 광고 전환 지연 시 기본 문구가 100ms 노출, 학교명 사례 익명화와 AC-17 표현 차이, 마침표 뒤 영문 오탐과 코드 분류, 취소 응답 유실 뒤 지갑 동기화 보완 요청.
- **Remediation**: 다음 예약이 있을 때만 SSE로 hasNext를 보내 전환 이벤트가 늦으면 기존 표시를 최대 500ms 유지한다. 마지막 광고와 중단·연결 해제는 즉시 만료한다. 마침표와 공백 뒤의 영문 응원을 도메인으로 오인하지 않고 명백한 코드 형식은 URL보다 먼저 분류한다. 응답이 유실된 취소는 주문 ID별로 목록에서 최종 상태를 확인하고 지갑을 다시 읽는다.
- **AC-17 예시 적용**: 학교명과 이름을 포함한 응원은 원문 그대로 로컬 검증한다. AI 허용 예시에는 같은 형식의 별빛초 김게임 화이팅을 사용한다. 실제 사용자의 예시가 무관한 모든 검토에 전송되는 것을 막기 위한 선택이며 승인 문구의 마지막 사례를 공통 지침에 글자 그대로 싣지 않았다. 해당 원문 자체를 신청하면 다른 문구와 같이 원문을 판정한다.
- **Post-review Head**: 2fa9b270c00e0e3cc5121d3eab044a76f0412c6b
- **Post-review Tree**: 01e97df2052a3d29b612080191c40dfd90e43106
- **Verification**: 전체 lint·typecheck·build·인증·레이서·경기 269+8·지갑·베팅·업적·전광판 비DB 26건 및 문서 검사 통과. 100ms 지연 전환과 500ms 만료 확인. Chrome에서 마침표 뒤 영문 2건을 모의 승인하고 취소 응답과 첫 상태 조회를 잃은 뒤 환급을 지연해 90P에서 120P로 한 번 반영되는 것을 확인했다. 첫 실행 Next 라우트 manifest 오류 후 빌드 완료 상태의 격리 서버에서 재실행 통과. 로컬 시험용 계정의 주문·잔액 대조 후 새 서버에서 재입장과 신청 가능 확인.
- **Residual risks**: 500ms를 넘는 이벤트 지연은 기본 문구가 보일 수 있다. 1회 상한으로 변경 후 독립 재검수는 생략했다. 새 지침의 실제 유료 모델 판정은 미검증이다.

### 전광판 시작음 스펙 승인

사용자가 A로 C2 시작음 AC-18과 전환 비교안을 승인했다.

## Plan Review Round 1/1 — 전광판 시작음

- **Status**: Done
- **Reviewer**: Codex Carson · 01a27304-b933-7540-ab6d-4a914fcd6d75 · plan_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 3281a3c311eea3f839961ef7f4b2c53a6c69e991bfd14328c92f67ba282a77b5
- **Reviewed Plan Hash**: 6c08f189c307ef649080b21fa341ed12efb5943619a7671a840c0ee4f2da1777
- **Evidence**: 두 정규화 해시 일치. spec.md 121·133행과 plan.md 76·77·125·143·163행 대조 결과 임의의 1초 제한 제거와 AC-18 범위, 음량 변경·실패 시 송출 유지 검증 보완 요청.
- **Remediation**: 정상 연결의 지연 시에도 유효한 첫 표시에 재생한다. 999·1000·1001ms, 효과음 25→75%, 404·디코딩 실패 시 노출 종료 비교를 포함했다. 1회 상한으로 보완 후 별도 독립 검수는 생략했다.

### T-261214024310V8JKTK-live-marquee-06 검증

- AC-18. 최초 startedAtMs만 추가해 주문 식별자를 공개하지 않는다. 편성 대기와 3D 장면이 재생 상태를 공유하고 기존 effects 입력을 사용한다. C2 원본 SHA-256 일치, MP3 44.1kHz 스테레오 1.2초.
- pnpm lint·typecheck·test:race 285건·인증·기본 레이서·지갑·베팅·전광판 비DB 26건 및 docs-audit 통과. 기존 3441 서버 보존을 위해 외장 격리 복사본에서 pnpm build 실행. 첫 빌드의 클립 배열 타입 오류 수정 후 성공, 소스 차이 없음.
- Chrome 1280×850 격리 빌드, 모의 SSE 및 Web Audio 시작 기록. 동일 문구 연속 두 주문이 두 번, 재접속과 3D 편성 변경 후 두 번 유지, 새 주문 후 세 번, 탑뷰 전환 후 세 번 유지. 최초 재접속 모의가 이전 시각을 그대로 재전송해 화면 확인 시간 초과. 실제처럼 더 최신 시각과 남은 시간을 보내자 통과했다. 전체 무음 중 미재생, 해제 후 지연 재생 없음. 홈은 C2 요청 0회.
- 동일한 30초 시각표에서 정상·404·디코딩 실패 모두 29,999ms에 광고가 보이고 30,000ms에는 복귀했다. 오류 두 경우 모두 클릭음 3회 정상. 외부 검토와 실제 결제를 사용하지 않았다.

## Feature Review Round 1/1 — 전광판 C2 적용 후 전체 범위

- **Status**: Done
- **Reviewer**: Codex Curie 01a2730c-831a-73a2-9a68-7ddf6cf68458 · feature_reviewer · subagent · model inherit · reasoning high · onUnavailable inherit
- **Review Scope**: feature
- **Review Round**: 1
- **Decision**: changes_requested
- **Base SHA**: bc73119b60aa81e9b771ac9a6c3e456e1bc737b7
- **Pre-PR Reviewed Head**: 5cce75d6af9d6c40dba043eb08de8c0a72491aef
- **Pre-PR Reviewed Tree**: 87bff89dd40faeb9393388173bad1fc42826d15d
- **Evidence**: 필수 문서 8개·87파일, 독립 비DB 69건과 해시·diff 검사 통과. 라운드 교체 때 C2가 중단됨을 재현했다. 리플레이 로딩·실패 시 전광판 누락과 학교명·이름 익명화 예시의 명세 표현 차이도 지적했다.
- **Remediation**: 장면 정리에서 C2만 재생을 이어가고 전체 정지·무음은 즉시 적용한다. 3D 준비·실패 및 리플레이 다운로드·오류 안내에 대기 간판을 재사용한다. AC-17의 학교명·이름 원문은 로컬 검증, 외부 예시는 익명화한다는 기존 해석을 유지했다.
- **Post-review Head**: e842ada0d5ae72bc35fd499ee5c9f680bbd022ed
- **Post-review Tree**: 422ce76f9fb0d171a2a4a9c7f545d0016e095408
- **Verification**: 격리 빌드·lint·typecheck 및 경기 277+8, 인증 7, 레이서 20, 지갑 39, 베팅 3, 전광판 비DB 26건 통과. 효과음 테스트에 장면 교체 시 C2 유지 검증을 추가했다. Chrome에서 동일 광고를 시점 변경 후에도 유지하고 리플레이 요청을 2.4초 지연 후 404 처리해 로딩과 오류 양쪽의 간판 표시와 C2 시작 횟수 불변을 확인했다. 모의 경기 타이밍 누락과 로딩 문구 단독 조회를 보완해 재실행했다. 정상·무음·음원 404와 손상·홈도 재검증했다.
- **Residual risks**: 1회 상한으로 보완 후 별도 독립 검수는 없다. AC-17의 AI 예시를 원문으로 해석하면 외부로 보내는 가상 이름과 차이가 있다. 실제 외부 검토·결제는 이번 오디오 검증에서 제외했다.
