# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: race-start-countdown 결정 (2026-12-16)`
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

[983라운드 변경 전후 비교](artifacts/change-report.html)

## SC-01: 재시도 기한과 출발 상한

- **Status**: RESOLVED
- **Question**: 게시 후 3.5초를 보장할 때 준비 재시도 기한과 출발 상한을 어떻게 조정할까?
- **Options**: 기존 14초 재시도 기한과 최대 17.5초 출발을 유지하거나, 준비 기한을 11.5초로 줄여 기존 출발 상한 15초를 유지한다.
- **Recommendation**: 기존에 성공할 준비 요청을 추가로 취소하지 않도록 14초 기한을 유지한다.
- **Answer**: 기존 재시도 기한 유지 · 늦어도 17.5초에 출발 (추천, 준비 실패로 인한 취소 최소화)
- **Decision**: 마감 후 첫 4초와 재시도 14초의 채택 기한은 그대로 두고 출발 예약은 게시 후 3.5초에 고정한다.
- **Spec Refs**: FR-1, FR-3, AC-1, AC-3

## SC-02: 베팅 중 계산과 결과 공개 분리

- **Status**: RESOLVED
- **Question**: 마감 후 재계산 지연을 줄이기 위해 60초 베팅 중 어느 단계까지 처리할까?
- **Options**: 마감 이후의 재시도만 최적화하거나, 편성 직후부터 비공개 계산·검증을 하고 마감 후 공개한다.
- **Recommendation**: 사전 계산과 복구로 계산 여유를 확보하고 마감 후 공개 검사와 재시도 기한은 유지한다.
- **Answer**: 사용자가 제안한 베팅 중 비공개 준비와 마감 후 공개·복구 방식을 현재 Feature의 추가 태스크로 구현하도록 승인했다.
- **Decision**: 검증된 원본을 같은 경기에서 재사용하고 마감 전은 비공개로 유지한다. 준비 실패 및 전원 탈락 환불 기준은 바꾸지 않는다.
- **Spec Refs**: FR-4, FR-5, FR-6, AC-5, AC-6, AC-7, AC-8

## SC-03: 신규 편성의 준비 기한과 공개 확인 한도

- **Status**: RESOLVED
- **Question**: 베팅 중 사전 계산을 도입해도 마감 후 계산에 14초를 더 허용할까?
- **Options**: 마감 후 기존 복구 시간을 유지하거나 물리 계산은 베팅 60초 안에 끝내고 마감 후 공개에만 최대 2초를 허용한다.
- **Recommendation**: 마감 후 재계산을 없애고 공개 확인에만 최대 2초를 할당해 출발 상한을 5.5초로 제한한다.
- **Answer**: 사용자가 14초 추가 대기의 필요성을 재검토하고 제안한 60초 내 준비, 마감 후 공개 최대 2초 및 준비 미완료 시 취소·전액 반환으로 스펙 수정을 요청했다.
- **Decision**: SC-01 및 SC-02의 마감 후 기한은 신규 경기에서 이 결정으로 대체한다. 공개 재시도도 같은 2초 안에서만 허용한다. 공개 확정 뒤 3.5초 출발과 전원 탈락 반환은 유지한다. 기존 14초 시험 기록은 이전 작업의 근거다.
- **Spec Refs**: AC-1, AC-3~8, FR-1, FR-3~6

## SC-04: 고정 출발과 첫 숫자 시점의 미확정 게시

- **Status**: RESOLVED
- **Question**: 베팅 마감 1초 후에도 공개 확인 중이면 첫 구호를 어떻게 처리할까?
- **Options**: 먼저 카운트다운을 시작하거나, 확인 후 남은 숫자만 안내하거나, 1초에 미확정 경기를 취소한다.
- **Recommendation**: 공개 확인에 기존 2초를 허용하고 마감 1초 뒤 3을 안내한다. 취소 시 남은 구호를 중단한다.
- **Answer**: 61초에 ‘3!’ 시작, 62초까지 공개 확인 유지. 최종 실패 시 카운트다운 중단 후 전액 반환.
- **Decision**: 신규 편성은 SC-03의 게시 기준 출발식을 마감 기준 4초 고정으로 대체한다. 확인 중에도 3을 안내한다. 마감 후 2초 정각 성공까지 인정하고 성공한 경우만 2·1·GO를 진행한다. 실패 시 남은 구호를 취소하고 한 번만 전액 반환한다.
- **Spec Refs**: AC-1~4, FR-1~3, FR-5

## D001: 채택 기준 출발과 기존 예약 호환 (2026-12-16)

- **Context**: 기존 예약은 게시 후 3초가 확보되지 않아 숫자 안내가 생략됐다.
- **Constraints**: 기존 경기의 출발·종료와 구버전 쓰기를 보존하며 준비 권한, 정산 및 시간 상한은 승인된 계약을 따른다.
- **Decision**: 신규 실행기는 게시 확정 P에 3500ms를 더한다. DB는 기존 예약식과 신규 예약식만 허용한다.
- **Rationale**: 마감 기준 대기는 준비 지연을 반영하지 못한다. 기존 예약 수정이나 버전별 이중 중계 기능 없이 공통 시각으로 맞출 수 있다.
- **Trace**: FR-1~3, AC-1~4 및 출발 예약·중계 통합 작업
- **Evidence**: 983라운드의 마감 후 3720ms 출발과 숫자 없는 SSE를 확인했다. transition.ts와 schema.ts에 기존 식이 중복되어 있고 planner.ts는 최소 3000ms를 요구한다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27c51-3eba-7670-824c-8f7eedcde7a4 (Hooke the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: 336e0bf3ebe88e1c8f73383de37d4a484918cf761c3f2ec8b6dfa20275012c85
- Reviewed Plan Hash: 49e4ffd459aa7def14f1a145fafb407f8ee499be6cda16216d2b29a34bb4e147
- Evidence: spec.md 41·43·53·57행과 plan.md 27·29·82~84·93·95행을 대조한 결과 시간 보정, 구버전 실행기 복귀, 음원 실제 중단 검증이 부족했다. 두 검토 해시 일치 확인.
- Remediation: 위 세 가지 검증을 계획에 반영했다. 검수 상한 1회로 수정된 계획의 재검토는 없으며 실제 호환 및 오디오 결과는 구현 후 확인한다.
- **Implementation Evidence**: AC-1~4. PostgreSQL 17.12 빈 DB와 기존 행에 대한 0022 적용·강제 실패 롤백·재실행, 956b324와 신규 실행기의 예약 인수, ±1ms 거부와 정산 1회 확인. 14000ms에서 출발 17500ms, 14001ms에는 취소·5P 반환 한 건을 확인했다. 이는 통제한 경계 시험이며 운영 환불 기록이 아니다.
- **UI Evidence**: [두 창 화면 비교](artifacts/change-report.html). 로컬 프로덕션 클라이언트와 통제한 스냅샷으로 Chromium 20개 시나리오 검증. 1280·390 두 창의 제어 시계에서 마감 후 3220/4220/5220/6220ms에 숫자와 GO 및 오디오 요청 일치, 마감 중첩 0ms. 모바일 경과 시계에서는 3226/4243/5236/6228ms에 표시됐다. 기기별 실제 스피커 지연과 운영 반영은 검증 범위 밖이다.
- **Checks**: 대상 67개, 경주 366개, 베팅 DB 25개, 런타임 DB 4개, lint·typecheck·build:race·build:init·build·diff 검사 통과.

### Feature Review Round 1/1

- Status: Done
- Reviewer: 독립 Codex subagent 01a27c5d-2034-7470-87be-ed51b725d142 (Epicurus the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Decision: changes_requested
- Base SHA: 956b324aa58072d8586aeb5cfe77fc0258ebeb7b
- Pre-PR Reviewed Head: 798ddce77a1ff4b82015698963a9f85f4e594ba0
- Pre-PR Reviewed Tree: 6324e8f3fac341d84fe5e39c8ae147a3b931485c
- Evidence: scene.ts 283–290, events.ts 62–109의 복구가 출발 경계를 넘으면 GO 누락(3499ms 준비·3505ms 표시). planner.ts 149–160의 900ms 미만 합성 경기 GO 누락(30·53틱). tasks.md 112–121 검사 명령과 상세 근거 보강 필요. 검토자 독립 검사 97개 및 diff 확인 통과.

- Remediation: 리플레이 준비 시각과 화면 재개 원인을 분리했다. 실제 재입장에는 지난 구호를 주지 않고 파일 준비가 출발 이전이면 다음 프레임에 GO를 허용한다. 첫 렌더링은 화면 반영을 확인한 후 발화한다. 30·53·54·55틱 합성 경기의 GO 길이는 500·884·900·900ms로 제한해 결과 우선순위를 지킨다.
- PostgreSQL: 0021에 기존 예약을 넣고 0022 제약 교체 직후 강제 실패시켜 제약과 이력 롤백을 확인했다. 다시 두 번 실행해 이력 22→23, 기존 행·스냅샷 유지 확인. 956b324 실행기가 신규 예약을 읽고 새 실행기가 구 예약을 읽어 각 15P 지급 한 건을 확인했다. 14초 재시도 성공 경기의 5P 반환은 전원 탈락이며 14.001초 지연 사례는 준비 실패 취소다.
- UI 검증 보완: 독립 타이머가 모의 서버 시각보다 약 10ms 먼저 스냅샷을 보내 경과 시계 검증에서 두 실패가 있었다. 발송 예정 시각 이전에는 보내지 않게 임시 도구를 수정했다. 추가 경계 실험에서 GO 노출에 앞선 음성 요청도 검출해 첫 프레임의 화면 반영을 기다리도록 보완했다.
- 최종 회귀: 제어 시계와 경과 기반 Chromium 20개 모두 통과. 6219ms 파일 준비·6225ms 화면 복구에서 1280·390 모두 GO 1회, 지연 파일·재접속·숨김 복귀·중간 입장 시 지난 음성 반복 0건. 시계 3220→5230→3300→4220→5220→6220에서 3·1·GO만 각 1회. AudioBufferSourceNode 시작·중단·연결 해제에 따른 마감 음성과 구호의 유효 구간 중첩 최대 0ms. lint, typecheck, 경주 368개, 초기화·제품 빌드와 diff 검사 통과. 잔여 지적 없음. 검토 상한으로 변경 후 대상은 별도 재검토하지 않았다. 운영 및 물리 스피커 검증은 제외했다.

## D002: 베팅 중 비공개 자료와 공개 기한 분리 (2026-12-16)

- **Context**: 기존 준비 함수가 계산과 게시를 함께 수행하므로 베팅 중 직접 호출하면 미리 파일이 공개된다.
- **Constraints**: 베팅 60초 보장, 재시작 복구, 마감 후 계산 금지, 게시 2초, 호환 예약 유지.
- **Decision**: PostgreSQL에 경기별 비공개 작업과 검증 원본을 일시 보관한다. 신규 편성 정책과 게시 권한을 구분하고 DB 시각을 기준으로 판정한다.
- **Rationale**: 메모리 유실과 공개 볼륨 접근 위험을 피하며 단일 경기의 제한된 저장 비용을 감수한다.
- **Trace**: FR-1·3~6, AC-1·3~8, 추가 작업 02
- **Evidence**: loop.ts의 prepare 호출과 publication.ts의 원본 대조, schema.ts races_attempt_check의 기존 4/14초 제약을 확인했다. 아래 구현 검증으로 확인했다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27c75-6a57-7b62-8669-386f8447249c (Poincare the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: e640dcf76e813ef0db8df273810efddc0b94057d8e4c8f6cfa921a8a4bdd4f53
- Reviewed Plan Hash: 4bb82eecc16e69c683633903e2e373b5362dca2a15c39dcb595d00da158ff678
- Evidence: spec.md 57행과 plan.md 35·95~96·117~118행 대조. 동일 응답 간 공통 누출과 재시작 시 세 번째 게시 위험이 검증에서 빠져 있었다. 두 해시 일치.
- Remediation: 각 금지 필드와 시험값 부재, 브라우저 요청 0건, 재시작 포함 최대 두 번의 게시 검사를 추가했다. 검수 상한 1회로 수정 후 계획은 재검수하지 않았다. 실제 동작은 구현 후 검증한다.

### 추가 작업 구현 검증

- Trace: preparation.ts와 store.ts에서 작업 권한·입력 해시·체크섬·비공개 저장을 처리한다. loop.ts와 publication.ts에서 계산과 공개를 분리했고 0023이 신규 편성 기한을 제한한다.
- Evidence: 경주·워커 372건, 격리 PG17 46건, 경계·복구 시나리오 23건, 모의 S3 재시작 5건 통과. 마감 후 신규 계산과 세 번째 게시 0건. 0023 롤백·재적용, 구 실행기 호환 확인. lint·typecheck·빌드·diff 통과. 기존 Edge Runtime 경고 7건 유지.
- Chromium 20건 통과. 제어 시계에서 390·1280 창 모두 마감 후 200ms에 다운로드, 700/1700/2700/3700ms에 숫자와 GO 음성 요청, 3700ms 첫 움직임, 중첩 0ms를 확인했다. 물리 스피커와 운영 S3·운영 환불률은 미측정이다.

## D003: 고정 출발과 공개 전 첫 구호 (2026-12-16)

- **Context**: 게시 후 3.5초 식은 공개 지연만큼 출발을 미루며 현재 중계표는 게시 후 3초 미만이면 숫자를 생략한다.
- **Constraints**: 마감 후 공개 2초, 출발 4초, 공개 확인 중에도 3만 허용한다.
- **Decision**: 신규 편성만 DB 정책으로 분기해 마감 기준 출발을 강제한다. 공개 전에는 마감 기준 첫 구호만 제공하고 성공 뒤 이어진 동일 구호는 중복 소비하지 않는다.
- **Rationale**: 첫 구호를 파일 다운로드와 분리하고 취소될 경기의 후속 안내와 구 예약 변경을 방지한다.
- **Trace**: 추가 작업 03, FR-1~3·5 및 AC-1~4
- **Evidence**: transition.ts의 publishedAt + 3500과 planner.ts의 3000ms 검사, snapshot.ts의 미게시 LOCKED 중계표를 확인했다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27c90-f20a-7c13-95e9-f4d26a33f471 (Newton the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: a7c29d0d58f291dd2ff95647c0d716d3ba7ef69359777a2ec34aaa7fbff7ffae
- Reviewed Plan Hash: 5e4d57a0ec275a35d77467728291b639993eb9660d80a6939191310d5393d20a
- Evidence: plan.md 94~99·119~129행과 36·112·127행 대조. 마감 즉시 취소 및 미확정·확정 경기의 인수 기준을 보강하도록 요청했다. 두 해시 일치.
- Remediation: T−1ms와 T의 상태·원장·게시 횟수 및 버전별 복구 경계를 계획에 반영했다. 검수 상한 1회로 변경 후 계획은 재검수하지 않았다.

### 고정 출발 구현 검증

- **Trace**: 신규 편성의 fixedStart, 0024_fixed_start.sql, transition.ts의 마감 기준 4000ms, snapshot.ts와 planner.ts의 공개 전후 공통 3 키, 경기장 음성·이벤트·동기화 처리를 확인했다.
- **Evidence**: 집중 73건, 경주 377건, PG17.12 수명주기 26건과 마이그레이션 9건, SQL 제약 364건, 런타임·베팅 DB 30건 통과. 공개 2000ms 성공, 2001ms 거부·후속 안내 및 이동 0건·전액 반환 1회·취소 15초 확인. 구 예약 두 식을 유지했다.
- 브라우저 44건 통과. 390·1280 두 창에서 제어 시계 1000/2000/3000/4000ms에 숫자·GO와 Web Audio 요청, 4000ms 첫 움직임, 중계 겹침 0ms를 확인했다. 경과 시계 GO는 4010~4055ms이고 실제 스피커 지연은 미측정이다.
- lint, typecheck, 빌드, diff 통과. 게시 테스트 1건 최초 시간 초과 후 전체 재실행에서 통과했다. 기존 Edge Runtime 경고 7건과 실행 환경에 따른 시간 편차가 남는다.
