# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: live-audience 결정 (2026-12-13)`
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

## SC-01: 응원 표시 단위

- **Status**: RESOLVED
- **Question**: 같은 응원과 겹친 말풍선을 어떻게 처리할까?
- **Options**: 기존 콤보 또는 발신 좌석별 독립 표시
- **Recommendation**: 발신 위치를 유지하는 독립 표시
- **Answer**: 사용자가 겹침 허용과 콤보 제거를 지정하고 표시 제한 제거를 포함한 제안으로 진행을 요청했다.
- **Decision**: 발신 관중 위에 개별 표시한다. 고정 슬롯과 합산 및 개수 제한을 제거한다.
- **Spec Refs**: FR-2, AC-3, AC-4

## SC-02: 분위기 메이커 조건

- **Status**: RESOLVED
- **Question**: ×10 콤보 참여를 어떤 조건으로 교체할까?
- **Options**: 서로 다른 10경기에서 응원 또는 누적 응원 10회
- **Recommendation**: 여러 경기 참여를 장려하는 10경기 응원
- **Answer**: 누적 응원 10회. 한 경기에서도 달성할 수 있다.
- **Decision**: 서버가 성공으로 접수한 본인의 일반 응원 10건이 조건이다. 경기 수는 무관하다. 거절과 중복 전송은 제외하며 이번에는 잠금 조건 문구만 바꾼다.
- **Spec Refs**: FR-3, AC-5

## SC-03: 화면 밖 발신 좌석

- **Status**: RESOLVED
- **Question**: 카메라 밖의 응원을 어떻게 처리할까?
- **Options**: 가장자리 방향 표시 또는 화면 안 관중만 노출
- **Recommendation**: 탑뷰에서도 참여를 볼 수 있는 가장자리 표시
- **Answer**: 화면 가장자리에 방향과 함께 표시한다.
- **Decision**: 화면 밖 좌석은 해당 방향의 경기 화면 가장자리에 개별 말풍선과 화살표를 표시한다. 시점 이동 시 같은 이벤트의 위치만 갱신하며 남은 표시 시간은 유지한다.
- **Spec Refs**: FR-2, AC-4

## SC-04: 관중석 배치와 만석 우선순위

- **Status**: RESOLVED
- **Question**: 관중석을 어디에 두며 표시 가능 인원이 넘으면 누구를 보여줄까?
- **Options**: 공통 선착순은 늦게 접속한 본인이 빠질 수 있다. 각 창에서 본인을 포함하면 화면별로 마지막 좌석의 인물이 달라질 수 있다.
- **Recommendation**: 정면 중앙부터 양쪽으로 채우는 3면 배치에서 내 자리를 보장한다.
- **Answer**: 사용자가 좌·상단 중앙·우 배치와 중앙부터 채우는 제안에 동의하고 본인은 반드시 보이며 나머지는 선착순으로 표시하도록 지정했다.
- **Decision**: 화면별로 현재 연결을 한 번 포함하고 나머지는 활성 연결의 입장 순으로 선정한다. 표시 한도와 실제 인원·응원 수를 분리한다.
- **Spec Refs**: FR-1, FR-2, AC-1, AC-7, AC-8

[변경 전후 비교](artifacts/change-report.html)

## SC-05: 관중 움직임과 발신자 구분

- **Status**: RESOLVED
- **Question**: 대기 중인 관중과 경기 반응을 어떻게 움직이고 응원 발신자를 어떻게 구분할까?
- **Options**: 기존 정지 관중과 민트 강조 유지 또는 개인별 동작, 경기 반응과 발신자 전용 이중 점프
- **Recommendation**: 작은 픽셀 동작을 엇갈리게 배치하고 직접 응원에만 큰 이중 점프와 입자를 쓴다.
- **Answer**: 사용자가 관중석을 더 활기차게 만들고 싶다고 했고, 민트 테두리 제거와 동작 줄이기를 포함해 제안한 대로 현재 Feature에 추가해 달라고 했다.
- **Decision**: SC-01의 개별 말풍선과 겹침 허용은 유지한다. 한 번 점프와 민트 테두리를 교체하고 서버 변경 없이 경기 사건에 반응한다. 동작을 줄이면 고정 말풍선과 내 자리 표시는 남긴다.
- **Spec Refs**: FR-2, FR-4, AC-3, AC-4, AC-9, AC-10, AC-11

## SC-06: 응원과 야유 문구를 어떻게 확장할까?

- **Status**: RESOLVED
- **Question**: 응원과 야유 문구를 어떻게 확장할까?
- **Options**: 응원 2개와 야유 2개 추가, 야유 2개만 추가, 야유 4개 추가
- **Recommendation**: 기존 응원과 함께 6개 응원, 2개 야유로 구성한다.
- **Answer**: 응원 4개 유지, 야유 4개 ‘우우우~’ ‘미끄러져라!’ ‘힘 빠졌냐!’ ‘집에 가라!’ 추가
- **Decision**: 생존 레이서에게 보내는 고정 문구 8개가 같은 3초 제한을 공유한다.
- **Spec Refs**: FR-2, FR-5, AC-6, AC-12

## SC-07: 야유를 분위기 메이커 조건에 포함할까?

- **Status**: RESOLVED
- **Question**: 야유를 분위기 메이커 조건에 포함할까?
- **Options**: 응원만 인정하거나 야유도 인정한다.
- **Recommendation**: 긍정적인 참여를 보상하도록 응원만 인정한다.
- **Answer**: 야유도 집계 (모든 관중 반응에 보상)
- **Decision**: SC-02의 누적 10회에 승인된 응원과 야유를 모두 포함한다. 현재 범위는 상점 조건 표시까지다.
- **Spec Refs**: FR-3, AC-5

## SC-08: ElevenLabs로 음원을 몇 종류 추가할까?

- **Status**: RESOLVED
- **Question**: ElevenLabs로 음원을 몇 종류 추가할까?
- **Options**: 기존 두 종류에 4개, 6개 또는 8개 추가
- **Recommendation**: 단독 2개, 단체 1개, 야유 3개를 추가한다.
- **Answer**: 6종 추가 (단독 환호 2, 단체 환호 1, 야유 3)
- **Decision**: 기존 2종을 유지해 단독 환호 3종, 단체 환호 2종, 야유 3종으로 운영한다.
- **Spec Refs**: FR-5, AC-13

## SC-09: 미리듣기 이후 관중 음원 선별

- **Status**: RESOLVED
- **Question**: 들어본 음원 중 어떤 파일을 남기고 언제 재생할까?
- **Options**: 인원별로 8종을 나누거나 선택한 5종을 응원·야유 두 그룹으로 운영한다.
- **Recommendation**: 선택한 파일만 로드하고 기존 직전 파일 제외 규칙을 유지한다.
- **Answer**: 사용자가 응원은 단독 1, 단체 1·2, 야유는 야유 2·3 중 하나를 무작위로 재생하고 나머지는 버리도록 지정했다.
- **Decision**: SC-08의 생성 이력은 보존한다. 미리듣기 번호를 대조해 응원은 short·swell·roar, 야유는 jeer·whistle을 사용하고 whoop·clap·boo는 프로젝트에서 제거한다. 기존 우승 시 단체 환호는 유지한다.
- **Spec Refs**: FR-5, AC-13, [음원 비교](artifacts/change-report.html#sounds)

## SC-10: 관중 칭호를 보여 주는 시점

- **Status**: RESOLVED
- **Question**: 여백이 넓은 좌석에서만 칭호를 계속 보이게 할까?
- **Options**: 여백별 자동 축소 또는 평소에는 모든 칭호를 숨기고 상호작용할 때만 표시
- **Recommendation**: 호버·터치·응원 시에만 장착 칭호를 보여 주고 본인의 노란 테두리와 ‘나’는 유지한다.
- **Answer**: 사용자가 추천한 동작을 현재 Feature에 추가해 구현하도록 요청했다.
- **Decision**: 평상시 작은 등급 막대도 숨긴다. 터치와 키보드 선택은 기존 관중석 상세에서, 응원과 야유는 개별 말풍선이 살아 있는 동안 발신자별로 확인한다. 기존 장착 정보와 홈의 관중석 상세는 유지한다.
- **Spec Refs**: FR-1, AC-2, AC-9, AC-14, [표시 비교](artifacts/change-report.html#titles)

## README 확인

docs/features/README.md 9행은 다음 작업을 레이서 도감으로 소개하지만 해당 기능은 이미 구현됐다. 같은 파일의 실시간 관중석 설명은 전체 인원과 표시 한도를 구분하지 않는다. README 수정 요청이 없어 이 파일은 보류한다. 새 요구사항과 중계 동작은 PRD와 중계 문서에 반영한다.

## SC-11: 반응 발신자의 표시 순서

- **Status**: RESOLVED
- **Question**: 응원 메시지에 누가 보냈는지 어떻게 표시할까?
- **Options**: 이름만, 칭호와 이름을 한 줄에, 칭호와 이름을 두 줄에 분리.
- **Recommendation**: 첫 줄에 [칭호] 닉네임을 두고 둘째 줄에 문구를 배치한다. 가용 폭이 작으면 칭호부터 생략한다.
- **Answer**: 사용자가 “기본 [칭호] 닉네임 + 응원 문구”를 선택했다.
- **Decision**: 응원과 야유의 기본 배치를 통일한다. 좁은 화면의 생략은 실제 폭에 따라 적용하며 공개 닉네임 또는 기존 자동 별칭만 쓴다.
- **Spec Refs**: FR-6, AC-14·15, [발신자 표시 비교](artifacts/change-report.html#speaker)

## SC-12: 호버 이름표 형식

- **Status**: RESOLVED
- **Question**: 경기장 관중을 가리킬 때 어떤 이름표를 표시할까?
- **Options**: 장착 칭호만 유지하거나 응원 작성자와 같은 [칭호] 닉네임으로 표시한다.
- **Recommendation**: 응원 작성자와 동일한 순서로 한 줄을 쓰고 미장착 시 이름만 남긴다.
- **Answer**: 사용자가 관중 호버에서도 [칭호] 닉네임으로 변경하도록 요청했다.
- **Decision**: AC-15의 공개 이름·칭호 순서를 호버에도 적용하고, 반응과 중복 표시하지 않는다. 게스트와 평상시는 기존 정책을 유지한다.
- **Spec Refs**: FR-7, AC-14~16, [호버 비교](artifacts/change-report.html#hover9)

## SC-13: 닉네임 부여 시점

- **Status**: RESOLVED
- **Question**: 로그인 관중에게 닉네임 미설정 상태를 둘까?
- **Options**: 최초 조회 시 생성하거나 첫 Google 로그인 시 부여한다.
- **Recommendation**: 첫 로그인 때 기존 고유 닉네임 생성 규칙을 적용해 모든 로그인 관중의 표시를 통일한다.
- **Answer**: 사용자가 Google 로그인 즉시 랜덤 닉네임을 부여하고 형용사, 동물 또는 식물, #번호 순서로 만들도록 요청했다.
- **Decision**: 첫 로그인 성공 시점부터 게임 닉네임을 보장하고, 재로그인에서는 기존 이름을 유지한다. 최초 직접 설정 규칙은 유지한다. [참고 저장소](https://github.com/woowa-babble/random-nickname)의 조합 방식을 참고한다. 식물 포함 자체 단어 목록과 숫자 3자리를 제안한다. 한글 6자까지 쓸 수 있어 10자 제한에 맞는다.
- **Spec Refs**: FR-7, AC-16~18, [랜덤 조합](artifacts/change-report.html#random9), [호버 비교](artifacts/change-report.html#hover9)

## D001: 연결별 좌석과 발신 권한 (2026-12-13)

- **Context**: 동일 계정의 두 창도 두 자리이며 기존 응원은 발신 창을 식별할 수 없다.
- **Constraints**: 단일 Node 프로세스와 기존 SSE를 유지한다. 홈 관전은 구제를 유발하지 않는다.
- **Options**: 계정별 한 자리, 공개 키만으로 발신, 공개 좌석과 연결 전용 증표 분리.
- **Decision**: 활성 구독과 동일한 수명으로 공개 키와 비공개 증표를 발급한다. 응원은 세션 소유와 증표를 함께 검증한다.
- **Rationale**: 다른 관전자가 본 공개 키를 복사해도 다른 사람의 아바타를 움직일 수 없으며 로그인 정보가 공개되지 않는다.
- **Trace**:
  - **DOING 시작 시점**: stream.ts의 listeners와 current.server.ts의 공유 런타임, events/observer.ts의 구제 경계를 확인했다.
  - **DONE 전 확정 시점**: 활성 연결과 계정 확인을 분리했다. GET 구독마다 새 키와 증표를 생성하고 등록 당시 세션 소유 여부를 확인한다. 장착은 활성 세션을 4초 간격으로 재조회한다. 구제는 경기장에만 남겼다.
  - **머지 후 확인**: 미병합
- **Evidence**:
  - **Commit**: 51733df
  - **PR**: 로컬 Squash
  - **Test/Log**: 아래 01 구현 검증과 tasks.md의 DB·경기 검사 결과

## D002: 관전자 집계와 화면별 좌석 선택 (2026-12-13)

- **Context**: 실제 관전자가 3면의 자리를 초과해도 각 창에서 본인이 보여야 한다.
- **Constraints**: 정면부터 채우고 퇴장 시 다른 자리는 그대로 유지한다. 응원은 인원과 무관하게 개별 표시한다.
- **Options**: 전역 선착순 하나 또는 공유 입장 순서에 창별 본인 교체 적용.
- **Decision**: 각 화면에서 선착순 명단의 마지막 자리만 필요할 때 본인으로 교체한다. 초과 인원과 시야 밖 좌석은 방향을 표시한다.
- **Rationale**: 집계·접속 순서를 변경하지 않고 후발 관전자에게도 자신의 아바타와 반응을 보여줄 수 있다.
- **Trace**:
  - **DOING 시작 시점**: SC-04와 10석 13명 예시로 선발과 퇴장 시나리오를 구분했다.
  - **DONE 전 확정 시점**: 실제 정면 22석과 측면 각 12석을 배치했다. 총 50명에서 마지막 입장 창이 46명 명단에 포함됐으며 화면 밖 표시와 칭호 탐색을 확인했다.
  - **머지 후 확인**: 미병합
- **Evidence**:
  - **Commit**: 581dc78
  - **PR**: 로컬 Squash
  - **Test/Log**: [기획 비교](artifacts/change-report.html). 아래 02 실제 Chrome 화면과 3개 폭 검증 결과를 참조한다.

## Plan Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Lorentz · 01a26e8c-daa8-7e60-a47c-a94c53d735a3 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 1ae4ef4d3a815565f5c7832e99671c2ce027df5e7d6e8c6d38b0802d31e2f830
- **Reviewed Plan Hash**: d2fc21b57eed4c8d4096e00dc5db8a1e8f31dd834bf951693edb4f7e2fe1f469
- **Evidence**: 두 문서의 정규화 해시 일치. AC-1~8와 계획 52~54·108~112행 대조 결과 만석 시 동시 창별 위치, 전송 지연과 수명, 비동기 인증 중 취소에 대한 기대 결과를 명시하도록 요청했다.
- **반영**: 검증 계약에 세 창의 명시적 명단과 퇴장 전후 좌표, 지연별 남은 수명, 권한 검사 중 해제·무효화와 정상 재시도를 추가했다. 검수 한도 1회에 따라 변경된 계획은 독립 재검수하지 않는다. 실제 결과는 구현 후 검증한다.

### 01 구현 검증

- 10석 13명, 창별 자기 자리, 입퇴장과 외형 변경 등 집중 18건 및 test:race 130건 통과. lint·typecheck·build와 diff 검사 통과.
- 독립 격리 PG17·프로덕션 빌드에서 합성 세션 1개로 홈·경기장 두 창과 게스트 홈 1개를 열었다. 세 키가 다르고 비공개 증표가 타 스트림에 없었다. 양쪽 장착 변경·복원 때 순서 유지, 종료 후 2명, 재연결 새 키와 후순위, HEAD 후 3명을 확인했다. 실제 Google 인증은 사용하지 않았다.

### 02 구현 검증

- [기존 고정 관중](artifacts/oldfront.png), [7명](artifacts/fewgroup.png), [50명](artifacts/realfull.png), [320px](artifacts/real320front.png). 정면 11열 폭 두 줄과 좌우 각 6석씩 두 줄로 46석을 쓴다. 정면 1열 6번에서 시작하고 마지막 자리는 오른쪽 2열 6번이다.
- 집중 15건과 test:race 134건, lint·typecheck·build·diff 검사 통과. 격리 PostgreSQL 17과 실제 Next 빌드에서 합성 세션 49개 연결에 50번째 창을 열어 46석, 본인 한 자리, 공개 관전 50명, 좌석 탐색, 게스트·로그인 전환과 장착 갱신·숨김·복귀, 첫 연결 퇴장 후 49명을 확인했다. Chrome 1440·390·320px 세 시점에 본인 자리 또는 방향 표시, 홈의 단일 연결과 좌석 확인을 검증했다. 게스트 전환 시 인증 전용 /api/bets는 401을 반환한다.

### 03 구현 검증

- 격리 PG17과 Next 프로덕션 Chrome에서 실제 모의 경기 14·15회를 사용했다. 베팅한 바나나의 기본 선택 후 수박으로 직접 변경하고 POST 200과 단독 환호를 확인했다. 첫 장시간 Node 시험에서는 이미 떠난 관중 요청이 거절되어 경주 중 유효한 연결로 다시 검사했다. 타인 증표 403 직후 10개 계정의 동일 문구 10건이 200, 서로 다른 발신 키와 말풍선 10개, 즉시 반복 429, 2.5초 후 제거, 대기자 방향과 환호음 단독·동시 비중첩을 확인했다. 390px 동작 줄이기·무음에서도 10건을 확인했다. 탈락한 콜라 캔은 409, 연결 해제 후에는 403. 상점 잠금 조건은 누적 응원 10회다.
- [동시 응원](artifacts/cheer1440ten.png) · [탑뷰](artifacts/cheer1440top.png) · [대기자](artifacts/cheer1440waiting.png) · [모바일](artifacts/cheer390ten.png). 승인대로 겹친 문구 일부가 가려질 수 있다. 구 버전은 새 연결 증표를 위해 새로고침이 필요하다.
- 별도 복제한 최종 코드에서 lint·typecheck·build, 자동 검사 총 229건과 docs-audit·diff 검사 통과. 실제 외부 OAuth나 운영 DB는 사용하지 않았다.

## Feature Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Mendel · 01a26eab-f8d4-7fb0-a5a4-d46ff048eb96 · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: d53587c0310350029e12046b86efe2277a8fcc30
- **Reviewed Tree**: e07bcec08c337e20572816c897d664b3e49571da
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 AC-1~8, ADR·문서·캡처 및 DB 테스트 범위를 확인했다. 독립 집중 60건과 diff 검사 통과. 최초 인증 예외 후 재시도 누락, 본인 아바타와 말풍선 겹침, 탑뷰 벨트와 방향 표시 겹침, 400ms 순방향 시계 보정 후 만료 지연을 지적했다.

### 최종 검수 1회 후 보완

- 인증 예외가 발생하면 활성 연결에서만 4초 후 다시 확인하고, 성공 전에는 기본 아바타를 유지한다. 시각 재측정 시 기존 말풍선의 수명을 줄일 수만 있게 했다. 본인 좌석이 가려지면 아바타를 상위 레이어에 표시한다. 탑뷰의 위아래 여백과 측면 말풍선 배치를 조정했다.
- 기존 229건에 회귀 4건을 더해 격리 DB 포함 233건, lint·typecheck·build·diff 및 docs-audit 통과. 18라운드 Chrome에서 10개 개별 응원과 내 자리의 상위 레이어, 1440·390px 탑뷰의 경계 표시를 다시 확인했다. 최종 캡처를 비교 문서에 반영했다. 모바일 상점의 UI 전환 중 자동화 클릭이 시간 초과되어 보관함 로드 후 상품 카드로 재검사해 ‘누적 응원 10회’ 표시를 확인했다.
- 일시적인 unavailable 뒤 테스트 도구가 끊긴 연결로 요청하면 403이었다. 실제 브라우저는 재접속하며 도구도 다시 연결한 뒤 통과했다. 재접속은 새로운 입장으로 처리한다. 캡처와 시험은 격리 빌드에 한정된다. 최종 검수 1회 제한으로 변경된 대상은 주 에이전트가 검증했고 독립 재검수는 수행하지 않았다.

## Plan Review Round 1/1 — 관중 동작과 야유 추가

- **Status**: Done
- **Reviewer**: Codex Confucius · 01a26ecb-e0f3-7543-8253-6db1101e2825 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 6b53d2d99a42a345ae39acb42b93f8e5a93739b220636c43974b67a12595b777
- **Reviewed Plan Hash**: 33c7d361012b24c38ec0ac70fa5e1377d3053a2461eb7ec5962120d37d5fc0b8
- **Evidence**: 독립 검토자가 Spec 50~65·85~102행과 Plan 40~70·81~105·114~163행을 대조했다. 동일 계정의 일부 세션 만료, 음향의 150ms 경계와 재생 중 입력, 관중 행동 분포와 입퇴장 중 시점, 칭호 최종값 검증 보완을 요청했다.
- **반영**: 검증 계약에 위 네 항목의 관찰 시점과 판정 기준을 추가했다. 검수 한도 1회에 따라 보완본은 재검수하지 않았다. 실제 세션 응답 순서와 브라우저 입력·재생 결과는 구현 단계에서 확인한다.

### 04 관중 반응 검증

- 첫 구현 세션은 사용량 제한으로 중단되어 같은 모델 설정의 새 작업자가 기존 변경을 이어서 완료했다. 8Hz로 자세만 갱신하고 우승 카메라를 낮춰 관중이 우승자 뒤에 남게 했다.
- 작업자 검증에서 lint, typecheck, build, diff 검사 통과. 경주 150건(집중 검사 39건 포함), 픽셀 효과 9건 통과. 고정 46석의 행동 9200회에서 들썩임 39.09%, 기울기 25.03%, 작은 점프 15.76%, 휴식 20.12%다. 두 점프의 정점은 250·750ms, 중간 착지는 500ms, 말풍선 종료는 2500ms다.
- 별도 프로덕션 빌드와 Chrome에서 실제 리플레이에 관중과 단계를 주입했다. 1440px 탑뷰 620ms 구간 46석 중 14곳의 표시 위치 변화, 동작 줄이기 7명 모두 이동 없음, 정면 및 390px 동시 말풍선 10개, 카운트다운·출발·우승 클로즈업·취소와 복귀를 확인했다. 04 검증 당시의 기존 환호와 4문구는 다음 태스크에서 확장한다.
- 실제 격리 웹 서버에 브라우저 1개와 SSE 50개를 연결·해제하는 작업을 세 번 반복했다. 매번 51명·46석에서 1석으로 돌아왔고 탑뷰→정면→탑뷰 선택 상태가 모두 일치했다. HUD 0초와 1초에서 서버 경과는 0.084초와 1.887초였다.

### 05 검증 · 야유와 음향

- ElevenLabs Sound Effects v3에서 프롬프트 여섯 개로 각 한 파일을 제작했다. 기존 두 파일은 보존했다. 신규 MP3는 44.1kHz 스테레오이며 Chrome에서 여덟 파일 모두 2초로 디코딩했다. 신규 단독 환호와 야유는 -16.7 LUFS, 단체 환호는 -14.1 LUFS, 최대 피크는 -2.6 dBFS였다. 음량 보정 후 로컬 파일만 사용한다.
- 격리 PG17 및 실제 SSE에서 8개 시험 계정의 문구 8개가 모두 200, 별도 말풍선 8개였다. 응원 직후 야유와 역순 모두 429, 3초 후 각각 200이었다. Chrome에서 기본 무음, 혼합 소리 한 건, 직전 음원 제외와 단독·단체·야유 구분, 여덟 파일 미리듣기를 점검했다. 320·390·1366·1440px에서 가로 넘침 없이 스크롤해 마지막 야유에 접근했다. 기존 favicon.ico 요청의 404는 관중 작업 범위 밖이다.
- [8명 동시 반응](artifacts/reactions-8.png) · [390px 조작부](artifacts/reactions-390.png) · [우승 카메라](artifacts/reactions-win.png) · [비교 보고서](artifacts/change-report.html#verified)
- 격리 빌드와 작업자 검증에서 lint·typecheck·build·diff 통과. 인증 6, 레이서 20, 경주 161, 지갑 8, 베팅 3, 픽셀 12, 격리 DB 46건으로 합계 256건 통과. 동일 계정 세션별 만료, 149·150·151ms, 유형 교차 2999·3000ms와 칭호 잠금 조건 포함. 업적 지급은 후속 범위다.

## Feature Review Round 1/1 — 관중 동작과 야유 추가

- **Status**: Done
- **Reviewer**: Codex Tesla · 01a26eeb-bc47-75d1-86df-0eac1cd40358 · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: 4a867faf505847dbca6cfddbe8fa26c42ac99303
- **Reviewed Tree**: 5a659ad6aa743d1c16ba9fd72249746f3301751f
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 78파일과 AC-1~13을 검토했다. 독립 97건, diff와 8개 MP3 검사 통과. 288×227 탑뷰의 31번 좌석 말풍선이 벨트 안으로 43.4px 들어갔다. 0ms 야유·50ms 응원·80ms 야유자 퇴장 후 150ms에 야유가 재생됐다. 충돌 및 탈락 시 3D 장면과 관중 표시의 변위가 달랐다.

### 추가 검토 후 수정 및 잔여 위험

- 탑뷰의 측면 관중 말풍선도 벨트 좌우 범위에 걸리면 상하 여백으로 보낸다. 실제 STANDARD 288×227에서 좌석 31번과 145×23 말풍선의 경계와 꼬리 방향을 검사했다.
- 150ms 후보와 재생 중인 음향의 기여 이벤트 순번을 추적한다. 퇴장으로 사라진 야유는 집계에서 빠지고 해당 음향에 기여한 반응이 남지 않으면 재생을 종료한다. 80ms와 200ms 퇴장 검사를 추가했다.
- 화면 흔들림을 캔버스·좌석·칭호·말풍선의 공통 부모에 적용했다. Chrome에서 동시 응원을 반복하면서 충돌 117프레임과 탈락 34프레임에서 캔버스 및 두 표시 영역의 원점 차이가 0.1px를 초과한 프레임은 없었다.
- 집중 34건과 전체 자동 검사 259건(경주 164건 포함), lint·typecheck·build·diff 통과. Chrome에서 8개 음원 디코딩 및 혼합 재생, 미리듣기와 4개 화면 폭을 재확인했다. 지적 세 건을 보완했고 미해결 지적은 없다. 독립 검토 한도 1회에 따라 변경된 코드와 추가 검사는 재검토하지 않았다. 실제 기기와 브라우저별 음향·성능 차이는 남는다.

## Plan Review Round 1/1 — 관중 음원 선별

- **Status**: Done
- **Reviewer**: Codex Dewey · 01a26f1a-7eff-79b0-af52-d1777ecf2381 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: a5e4e0237a8db204179ef944e9629a1317a19f682ae7fa88968291c1337ae54a
- **Reviewed Plan Hash**: 02fd69fab9a755c827ccb2c72b55baf829ef783f996623446f054ccad933e26b
- **Evidence**: AC-6과 FR-4, 비기능 요구에 대해 검토자가 Plan 61·139·157·159·171~172행을 대조했다. 발신 창 구별, 들썩임 간격·변위, 입퇴장과 동시 응원 검증 조건을 보완했다. 한도 1회이므로 수정 계획은 독립 재검수하지 않았다.

### 06 음원 선별 및 회귀 검증

- 미리듣기 번호를 유지해 short·swell·roar를 응원에, jeer·whistle을 야유에 사용한다. 우승은 swell·roar만 사용하며 응원과 직전 환호 기록을 공유한다. 제외 MP3 3개와 제품 참조를 제거했다. 외부 원본은 변경하지 않았다.
- 격리 프로덕션 빌드 Chrome에서 음소거 해제 후 지정한 관중 MP3 5개만 각각 한 번 요청하고 모두 2초로 디코딩했다. 한 명 응원 시 swell과 roar가 연이어 선택됐다. 야유는 whistle 이후 jeer였고 혼합 10건은 말풍선 10개와 소리 하나였다. 모바일 390px과 미리듣기 5개도 확인했다.
- 모의 관중 1→50명 전환과 10건 동시 반응을 세 차례 반복해 46석, 탑뷰·정면·탑뷰 버튼 선택과 HUD 진행을 확인했다. 임시 테스트에서 동일 계정 두 활성 연결 중 B가 요청했을 때 두 SSE 모두 B 발신 키를 받았고 B만 점프했다. 고정 키 46개를 1ms 간격으로 5초씩 검사해 들썩임이 125ms 구간마다 일정하고 1·2·3px 범위임을 확인했다.
- lint, typecheck, build, diff와 자동 검사 273건 통과. 경주 167, 픽셀 효과 23, 인증 6, 레이서 20, 지갑 8, 베팅 3, 격리 PostgreSQL 통합 46건을 포함한다.

## Feature Review Round 1/1 — 음원 선별 후 전체 검토

- **Status**: Done
- **Reviewer**: Codex Newton · 01a26f1f-84bf-7643-8260-784982f30c0e · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: 86198a89d362129f89fd38026d50858a5ab5a2fb
- **Reviewed Tree**: ce6ec0467fbb7a9dd5a34b0f0a328fbdfd2692c9
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 75파일과 AC-1~13 검토. 독립 118건, diff 검사와 MP3 5개 형식 통과. 288×227 탑뷰에서 31번 좌석 점프 중 말풍선 상하 반전과 23번 좌석 가림, 레이서 이름표의 화면 흔들림 동반 문제를 지적했다.

### 음원 선별 검토 후 표시 보완

- 작은 탑뷰에서 보이는 좌석의 말풍선은 측면 여백 너비로 줄바꿈하고 정지 시 머리 좌표를 기준으로 위아래를 결정한다. 화면 상단에서 점프한 좌석이 갑자기 화면 밖으로 전환되지 않도록 실제 여백만큼 도약을 제한한다. 레이서 이름표는 흔들림 부모 밖에 두고 관중 좌석과 말풍선만 캔버스와 함께 이동시킨다.
- STANDARD 288×227의 좌석 23·31 정점과 착지를 포함한 집중 테스트 37건 통과. Chrome의 288×227 난투 리플레이에서 각각 80프레임 동안 말풍선 세로 이동 범위가 5.95px와 10.29px였으며 레이서 이름표가 흔들림 부모 밖에 있었다. 충돌·탈락 155프레임에서 캔버스와 관중·말풍선 원점 차이 오류 0건. 음원 5개만 요청·재생하고 미리듣기와 모바일에서 재확인했다.
- 수정 후 lint, typecheck, build, 경주 167건, 픽셀 23건, diff 검사 통과. 지적 2건은 보완했다. 검토 한도 1회로 보완본은 별도 독립 검토하지 않았다. 좁은 화면에서 다른 말풍선과의 겹침은 허용하며 기기별 글꼴 차이는 남는다.

## Plan Review Round 1/1 — 관중 칭호 노출

- **Status**: Done
- **Reviewer**: Codex Socrates · 01a26f2c-7b7a-7582-b141-3347dcaebc7b · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 5f271f5fa53c2a286bb5bfd93a465fc2da2f661f115728eedaee374e3e1b28b9
- **Reviewed Plan Hash**: ed30aa5e411518fca5a1afbaccbbe5869ed20bd264e2f61feb56c251b2d529b9
- **Evidence**: Spec 52~69·81~87·99~108행과 Plan 64~82·123~191행 대조. 상세의 장착 칭호 대조, 야유 표현과 거절 전파·쿨타임 판정 기준을 검증 계약에 보완했다. 검토 한도 1회에 따라 보완본은 독립 재검토하지 않았다.

### 07 관중 칭호 검증 결과

- 구현 담당 Ptolemy (01a26f2d-f0f3-7633-9b02-70ecc0150583). AC-2·9·14 관중석과 말풍선이 현재 장착 명단을 공유하고 반응이 있으면 말풍선에만 칭호를 표시한다. PRD·디자인 시스템 반영, 공용 UI·토큰·테마·쇼케이스 변경 없음.
- lint, typecheck, build, git diff --check 통과. race 169건과 나머지 106건(격리 PostgreSQL 포함) 통과. 임시 검사에서 비로그인 POST 401은 전파 함수 호출 전 반환, 종료 경기 409 전파 0건 후 즉시 유효 요청 200 확인.
- 로컬 프로덕션 빌드 Chrome, 실제 리플레이와 모의 SSE 명단 사용. 1440·390·320px, 7명·50명에서 기본 칭호와 등급 막대 0개, 노란 테두리와 나 유지. 호버와 응원의 종료 순서를 바꿔도 러버덕 집사 한 개만 유지 후 종료. 장착 해제 시 사라짐. 터치·키보드 상세의 뉴턴의 후예, 러버덕 집사 및 미장착 확인. 닫은 뒤 잔류 없음.
- 정면·탑뷰·추적, 동작 줄이기, 대기자 야수의 심장, 동시 반응, 야유 마찰력 분석가, 붉은 말풍선·아이콘과 아바타 구분 확인. 좁은 화면에서 동시 말풍선 겹침은 허용. 홈 게스트 상세 확인. KO·충돌 중 위치 검사 오류 0건. 실제 다중 기기 동시 접속 부하 검증은 하지 않음.

## Feature Review Round 1/1 — 관중 칭호 노출

- **Status**: Done
- **Reviewer**: Codex Darwin · 01a26f34-6607-74c1-8fe3-3a7300730e4a · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: ffe49d9d6816ff186be0f1f48d944eda8b0bfb7c
- **Reviewed Tree**: b8185a8b641b5b4635df5d5f8641abf114051d78
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 76개 파일 및 AC-1~14 대조. 독립 테스트 120건과 diff 검사 통과. 실제 좌표 함수로 358×338 정면 점프 시 말풍선 상하 반전 및 본인 1번과 발신 12번 칭호 겹침, 288×227 정면 대기자 벨트 침범 및 추적 상단 발신자의 하단 이동 재현.

### 리뷰 후 보완과 잔여 위험

- 정면·추적도 정지 머리 위치를 기준으로 방향을 고정하고 점프 높이를 예약했다. 정면 대기자 문구는 위쪽으로 이동하고, 본인과 겹치면 화면 내 말풍선은 위아래로, 경계 표시는 같은 방향에서 가로 여백으로 이동한다. 추적 시 폭이 연속으로 바뀌어도 재측정 중 표시한다.
- 임시 실제 좌표 검사에서 358×338 정면 1번의 점프 중 y=99.8→89.3→85.8→89.3→99.8, 본인이 1번인 경우 12번 문구 y=13.1 고정. 288×227 대기자 y=6, 추적 상단 본인 표시 옆 x=174·y=6·최대 너비 108. 네 재현 조건 통과. 최종 빌드 Chrome 1440·390·320px 평시, 호버·상세, 만석 대기자, 탑뷰·추적 반응 재검사 통과. lint·typecheck·build·race 169건 재검증.
- 미해결 리뷰 지적 없음. 검토 한도 1회로 위 수정은 기존 검토 대상과 달라 독립 재검토하지 않았다. 동시 반응끼리의 겹침은 허용하며 모든 카메라 이동 경로를 확인한 것은 아니다.

## D003: 반응별 공개 닉네임 (2026-12-13)

- **Context**: 관중 명단에는 외형만 있고 응원과 야유에 작성자가 필요하다.
- **Constraints**: 관전만 하는 사람의 이름과 인증 정보는 전파하지 않는다.
- **Options**: 명단 전체에 닉네임을 추가하거나 승인한 반응에만 포함한다.
- **Decision**: 승인 시 읽은 공개 닉네임을 반응에만 포함한다. 칭호는 기존 외형 명단을 따른다.
- **Rationale**: 발신자가 선택한 공개 이름을 표시하면서 관전만 하는 사용자의 공개 범위를 유지한다.
- **Trace**:
  - **DOING 시작 시점**: SC-11, FR-6, AC-15
  - **DONE 전 확정 시점**: 실제 이벤트와 PostgreSQL 별칭, Chrome 표시를 아래 08에서 확인했다.
  - **머지 후 확인**: 미병합
- **Evidence**:
  - **Commit**: 41e4545
  - **PR**: 로컬 Squash
  - **Test/Log**: 08 검증 결과 및 [발신자 비교 시안](artifacts/change-report.html#speaker)

## Plan Review Round 1/1 — 반응 작성자

- **Status**: Done
- **Reviewer**: Codex Goodall · 01a26f46-e3ca-78a3-907b-a473198cf42d · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 4f5f13226373492440ab76e10fa34b43e0002ea60a0702748dfec8d7ed66da30
- **Reviewed Plan Hash**: 6074f97732e2bb448cb9bb262f6e5387fe9c0ab92b679ef2f3a2c944d179c9bb
- **Evidence**: Spec 72·110행, Plan 86·88·138·154~155·206~207행 및 두 해시 확인. AC-15와 이름·칭호 변경 전후 판정, 독립 측정에 따른 세 폭의 기대값, 최초 별칭 생성 후 두 거절 시 DB 잔존과 무전파·즉시 재시도를 보완했다. 한도 1회로 변경 계획의 별도 재검토 없음.

### 08 반응 작성자 검증 결과

- Maxwell (01a26f48-38de-7fa0-a335-a050391a1da7) 구현. Turing (01a26f4f-4149-7271-b92e-d6ed8a6ca670) 정면에서 말풍선이 트랙을 가리는 사례 보완. 지정 공용 문서 3개 갱신.
- lint·typecheck·build와 diff 검사 통과. race 171건과 나머지 107건 통과. 임시 PostgreSQL에서 두 계정의 실제 이름·별칭을 수신 이벤트와 대조했다. 최초 별칭 생성 후 세션 만료와 경기 종료 시 별칭만 유지하며 무전파·즉시 재시도·잔액 보존을 확인했다.
- 실제 빌드와 리플레이·모의 이벤트로 Chrome 1440·390·320px 확인. 7명, 만석 50명, 자동 별칭, 미장착, 10자 이름, 대기자, 탑뷰 동시 반응 및 추적 야유 검증. 닉네임은 코드오랑우탄 유지 중 장착 칭호만 뉴턴의 후예로 바뀌고, 만료 후 다음 발행은 빨간사과로 갱신. 홈은 기존 미노출 계약 테스트로 검증했다.
- 분리 측정한 첫 줄 폭 193.375/141.398/84.422px에서 각각 전체/이름만/이름 말줄임. 첫 줄 높이는 모두 20px. 320px 정면에서 두 줄 말풍선 높이 31px, 상단 여백 4px. [320px](artifacts/speaker-320.png) · [390px](artifacts/speaker-390.png). 동시 말풍선끼리 겹칠 수 있다. 실제 다기기 부하 검증은 제외했다.

## Feature Review Round 1/1 — 반응 작성자

- **Status**: Done
- **Reviewer**: Codex Bacon · 01a26f53-5ef2-7e10-8e1d-c50307ec5205 · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: 41e45450dafe0d4d8773ff9e3fdaae23096a5f99
- **Reviewed Tree**: d5f44483d0e7fdbb3896ce223f6eb91a4f876279
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 80개 파일, AC-1~15 및 독립 테스트 131건과 diff·MP3 검사. 288×227 STANDARD에서 정면 12번 점프 시 말풍선에 아바타 가림, 31번 방향 말풍선이 트랙 중앙을 가림, 탑뷰 1번 본인 표시가 26번 좌석과 겹침을 투영 좌표에서 재현했다.

### 반응 작성자 리뷰 후 보완과 잔여 위험

- 288×227 정면 뒷줄은 점프 여유가 없으면 머리 옆에서 가리키고 가운데 좌석의 기울기에 따라 좌우가 바뀌지 않게 했다. 좌우 화면 밖 표시는 상단에 붙이고, 탑뷰 위쪽 본인 표시는 벨트 위 48px 안에 두었다. 디자인 시스템 반영.
- 실제 투영 함수와 Chrome 320×568 검증. 정면 12번 점프 시 x=144, 말풍선은 x=163부터 너비 119px. 31번 방향 말풍선 y=6~43px. 탑뷰에서 본인 x=144, 26번 x=247의 중앙이 해당 좌석 버튼에 적중했다. lint·typecheck·build·race 171건 및 diff 검사 통과.
- 리뷰 지적 3건의 재현 조건을 해결했다. 검수 한도 1회로 변경된 대상은 독립 재검토하지 않았다. 작은 화면에서 말풍선끼리 겹치거나, 긴 이름과 문구가 말줄임될 수 있다.

## D004: 발급 시점과 호버 공개 범위 (2026-12-13)

- **Context**: 반응 경험이 없는 로그인 관중도 이름표가 필요하다.
- **Constraints**: 공개 명단에 닉네임을 넣지 않으며 기존 사용자 이름과 첫 직접 변경 권리를 지킨다.
- **Options**: 전체 닉네임 명단 전파 또는 로그인에서 이름을 먼저 보장하고 활성 키 하나로 조회한다.
- **Decision**: 세션 발급이 성공하기 전에 고유 닉네임을 저장한다. 단일 관중 호버 조회를 추가한다.
- **Rationale**: 최초 조회 순서에 의존하지 않고 동시 접속 중 같은 계정 이름이 유지된다. D003의 명단 비공개 원칙을 유지한다.
- **Trace**:
  - **DOING 시작 시점**: SC-12·13, FR-7, AC-16~18
  - **DONE 전 확정 시점**: 세션 발급 경계·이름 충돌·단일 조회와 표시 동작을 09에서 검증했다.
  - **머지 후 확인**: 미병합
- **Evidence**:
  - **Commit**: d319ae8
  - **PR**: 로컬 Squash
  - **Test/Log**: [닉네임 시안](artifacts/change-report.html#random9)

## Plan Review Round 1/1 — 첫 로그인과 호버

- **Status**: Done
- **Reviewer**: Codex Carver · 01a26f66-7cd5-7e52-b8c6-79584e78fc53 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: 1f6310e494896aeca1582d5c2ad027942f40462da95082ca0d904f28cda8ef88
- **Reviewed Plan Hash**: d481638ae873b76790ac0c3a9006741b1d5fb4e6694a775c18e427470b41be88
- **Evidence**: AC-1~18 대조 및 두 해시 확인. Plan 90~95·112~113·162·227행을 근거로 실제 Better Auth 발급 실패·미발급·복구 확인과 D004 근거를 보완했다. 한도 1회로 독립 재검토하지 않았다.

### 09 첫 로그인과 호버 검증 결과

- Huygens (01a26f67-d7e2-7192-9db4-1453000a2572) 구현. Better Auth 1.7.30 oauth2/link-account.mjs 316~334행에서 사용자·계정 저장 후 373행 createSession 호출, db/with-hooks.mjs에서 세션 INSERT 전에 create.before 완료를 기다린다. 기존 계정이 커밋된 뒤 이름을 보장하고 발급 실패 시 세션을 만들지 않는다.
- 합성 콜백과 실제 Better Auth 내부 어댑터·격리 PostgreSQL로 첫 세션 직후 SQL, 동시 생성, 기존 이름 유지, 첫 직접 변경, 5회 중복 후 세션 0건과 복구를 검증했다. 인증 7, 레이서 20, 경주 176, 지갑 8, 베팅 3, 픽셀 23, DB 12+24+6+7 총 286건 통과. lint·typecheck·build·diff 검사 통과. 외부 Google 동의 화면은 사용하지 않았다.
- 로컬 실제 라우트는 없는 키에 204 및 private, no-store. 대상 이름 확인은 DB·스트림 테스트로 검사했다. Chrome은 실제 빌드와 리플레이, 모의 관중 및 단일 이름 응답을 사용했다. [390px 호버](artifacts/hover-390.png). 1440·390·320px, 7·50명, 장착·미장착·본인·긴 이름·게스트, 750ms 늦은 이전 이름 무시, 퇴장과 터치 닫기, 응원 단독 표시·만료 복귀 및 홈 상세 확인. KO 카메라 이동 시 마우스 밖으로 벗어나는 좌석을 고려해 고정 구간에서 좌석 전환을 검사했다.

## Feature Review Round 1/1 — 첫 로그인과 호버

- **Status**: Done
- **Reviewer**: Codex Ampere · 01a26f71-6f59-7d43-bc08-bc8741b0686f · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: d319ae8ff0234a2c872de2153ddd48a14909b8ba
- **Reviewed Tree**: 555f6d0d95a2523061e68e3297c006b48927d460
- **Evidence**: ac49fac449e7802eb6fda6a98279c11c7103707f부터 91파일·AC-1~18 독립 테스트 137건, MP3·diff 확인. 358×338 정면 본인 12·호버 2 겹침, 288×227 탑뷰 본인 25·발신 23 꼬리 이탈과 정면 본인 16·발신 12 가림, 536×128 탑뷰 본인 23·발신 1 방향 표시의 벨트 침범.

### 첫 로그인과 호버 리뷰 후 보완 및 잔여 위험

- 내 자리 투영을 호버 이름표 배치에 반영하고 측면 말풍선 좌우 여백을 본인 표시 기준으로 계산한다. 탑뷰에서 아래 본인에게 밀리던 위쪽 발신자는 측면 꼬리를 사용하며, 높이가 짧은 가로 화면의 방향 표시는 벨트 옆에 둔다.
- STANDARD 실제 투영 함수의 정지·점프 정점에서 재검사했다. 358×338 정면 본인 12번 y=38~60일 때 호버 2번 y=10~32. 288×227 탑뷰 23번 발신은 x=61·y=5와 왼쪽 꼬리, 본인 25번 x=41. 정면 발신 12번의 오른쪽 끝은 x=125, 본인 16번 x=175. 536×128 탑뷰 방향 표시는 x=380부터이며 벨트 오른쪽 경계는 약 286이다.
- lint·typecheck·build와 race 176건, diff 검사, 1440·390·320px Chrome 호버와 홈 재확인 통과. 네 재현 조건에서 미해결 사항 없음. 검토 한도 1회로 변경 후 독립 재검토는 하지 않았다. 모든 장면의 관중 겹침을 제거하지는 않으며 동시 응원은 서로 겹칠 수 있다.
