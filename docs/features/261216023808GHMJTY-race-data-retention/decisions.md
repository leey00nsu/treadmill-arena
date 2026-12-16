# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: race-data-retention 결정 (2026-12-16)`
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

## SC-01: 경기 상세 보관 기한

- **Status**: RESOLVED
- **Question**: 정산이 완료된 경기의 상세 결과·충돌·중계표를 얼마 동안 유지할까?
- **Options**: 24시간은 저장량이 작고, 7일은 장애 조사가 가능하며, 30일은 장기 조사에 유리하다.
- **Recommendation**: 종료 후 7일 동안 조사 자료를 유지한다.
- **Answer**: 종료 후 7일을 선택했다.
- **Decision**: 종료·취소 확정 시각에서 168시간이 지난 뒤 보호 조건을 모두 통과한 상세만 정리한다.
- **Spec Refs**: FR-1, AC-1~3

## SC-02: 업적 활동 정리 범위

- **Status**: RESOLVED
- **Question**: 처리된 업적의 불필요한 잔여 자료도 이번 범위에 넣을까?
- **Options**: 처리 후 30일이 지난 잔여 자료까지 선별하거나 경기 데이터에 집중한다.
- **Recommendation**: 처리와 동시에 본문이 없어지는 현행 정책을 유지하고 독립적으로 불필요함을 증명한 잔여 자료만 대상으로 한다.
- **Answer**: 처리 후 30일이 지난 불필요한 상세 내용까지 정리한다.
- **Decision**: 처리 시 본문을 즉시 제거하는 동작은 유지한다. 720시간 후 잔여 상세 중 불필요함을 입증할 수 있는 값만 정리한다. 남는 값이 모두 필수라면 삭제 대상은 0건이다.
- **Spec Refs**: FR-2, AC-3~4

## SC-03: 운영 적용 방식

- **Status**: RESOLVED
- **Question**: 기존 데이터까지 포함한 자동 정리를 어떤 방식으로 시작할까?
- **Options**: 관리자 미리보기 후 활성화하면 사전 검토가 가능하고 배포 후 시작하면 별도 조작이 필요 없다.
- **Recommendation**: 관리자 권한으로 대상과 보호 건수를 확인하고 활성화한다.
- **Answer**: 초기화 이후 기한이 되면 자동 정리를 시작하고 관리자 화면에서 결과를 확인한다.
- **Decision**: 관리자 활성화나 수동 삭제 버튼 없이 기본 자동 실행하며 결과는 읽기 전용으로 제공한다.
- **Spec Refs**: FR-4, AC-6~7

## SC-04: 테스트 서버 초기화 범위

- **Status**: RESOLVED
- **Question**: 일회성 초기화에 로그인 계정을 포함할지와 실행 시점은 언제인가?
- **Options**: 피처 배포 시 전체 초기화, 즉시 전체 초기화, 배포 시 계정 유지 초기화 중 선택한다.
- **Recommendation**: 배포 시 테스트 계정과 게임 자료를 모두 초기화하고 필수 배포 상태 및 기본 레이서를 유지한다.
- **Answer**: 이번 피처 배포 때 계정·세션을 포함한 모든 게임 데이터와 리플레이를 초기화하고 1라운드부터 시작한다.
- **Decision**: 대상 테스트 인스턴스에 한정한 별도 일회성 절차로 실행한다. 재로그인하면 새 계정이 생성된다. 일반 마이그레이션, 자동 정리, 재배포, 재시작에 초기화를 넣지 않는다.
- **Spec Refs**: FR-5, AC-8

## D001: 경기 상세 경량화와 참조 조회 (2026-12-16)

- **Context**: 경기 상세와 충돌체가 무기한 쌓이고 파일 참조 확인이 순차 조회된다.
- **Constraints**: 기존 운영 계약과 승인된 보존 범위를 지킨다.
- **Decision**: 활성 입력 제약은 유지하고 확정·정산된 과거 경기만 표식을 두고 경량화한다. 양쪽 참조에 일치하는 인덱스를 사용한다.
- **Rationale**: 행 전체 삭제 시 전적과 지급 근거가 사라진다. 참조 의미를 유지하면서 조회량을 줄인다.
- **Trace**: FR-1~3, AC-1~5·7, store.ts·settlement.ts·replay-retention.ts
- **Evidence**: 위 경로와 현행 계약을 대조했다. 아래 검증 결과를 참조한다.

- **Implementation Evidence**: 0025_race_retention.sql, data-retention.ts, replay-retention.ts. PG17 롤백·재적용, 경주 378건, 업적 27건, 베팅 25건, 정리·랭킹·런타임 각 5건, lint·typecheck·build:race 통과. 업적 처리 후 잔여 필드 중 안전하게 지울 상세는 0건이다.

### Performance Evidence

- **Requirement / Scenario**: AC-1~5·7, 경기·출전 테이블 누적량 및 리플레이 파일의 64개 참조 조회.
- **Goal / Guardrails**: 연간 3~5GiB 이하 추정과 조회 비용 감소. 정산 차이·출발 오류 0건.
- **Status**: 격리 측정 완료. 운영 디스크 반환량은 미측정.
- **Before Run**: 2026-12-16 02:51 UTC, 4089fe8, 0024, bench.cjs SHA256 5131b5244c9069a9e5827022411f2fdfb00cfc4dba88594b650c1ba5d18cc9ee.
- **After Run**: 같은 날 02:53 UTC부터 동일 도구, 4089fe8에 01 작업 0025 적용. 측정 구현 보존 커밋 4b25b90dcbd1f016ef7198a37241d3b41fb93f93. 최종 검수의 정산 보호 조건과 파일 잠금 수정 이전 측정이다. 원본별 UTC 시각과 측정 단계는 JSON 참조.
- **Environment / Workload**: Darwin arm64 25.5, Node 22.23.2, Docker PG17.12 128MB shared_buffers, fsync on, seed 42. 합성 1만 경기 중 5,100개 처리, 4,900개 상세 보존. 장기 참조 10만 경기.
- **Reproduce**: [절차·환경·명령](artifacts/performance/METHOD.md), [스크립트](artifacts/performance/bench.cjs.txt).
- **Sampling / Statistics**: 워밍업 3회 후 20회, 캐시가 데워진 상태. 동일 장기 표본, 초기 ID 생성 수정 경위와 재구성 차이는 절차에 명시.

| 지표 / 시나리오 / 통계 | 단위 | 개선 방향 | Before (실측) | After (실측) | 절대 변화 | 상대 변화율 (%) | 개선율 (%) | 목표 / 판정 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 참조 조회 중앙값 | ms | 낮을수록 | 41.1245 | 0.613 | -40.5115 | -98.51 | 98.51 | 개선 |
| 참조 조회 p95 | ms | 낮을수록 | 51.741 | 0.761 | -50.980 | -98.53 | 98.53 | 개선 |
| 중앙 공유 블록 | 개 | 낮을수록 | 11201 | 230 | -10971 | -97.95 | 97.95 | 개선 |
| 재구성한 관계 크기 | B | 낮을수록 | 422608896 | 228376576 | -194232320 | -45.96 | 45.96 | 개선 |
| 동시 정산 중앙값 | ms | 낮을수록 | 8.809 | 13.5845 | 4.7755 | 54.21 | -54.21 | 회귀 |

- **Side Effects / Limitations**: 정리 직후 할당량 431439872B로 증가. WAL 270600720B, 미리보기 약 2.2초, 20건의 제어 시계 경주 출발·정산 오류 0건. 다른 테이블·백업·파일·누적 팽창 제외.
- **Evidence**: [Before](artifacts/performance/long-before.json), [After](artifacts/performance/long-after.json), [원본 집계](artifacts/performance/summary.json), [환산식](artifacts/performance/results.cjs.txt).
- **Conclusion / Follow-up**: 연 255500경기에서 상세 4900건과 요약 250600건의 재구성 크기로 10.06→1.15GiB 추정. 운영 실측과 구분하고 지연·할당량 추이를 모니터링한다.

## D002: 정리 상태 읽기 경계 (2026-12-16)

- **Context**: 웹은 리플레이에 쓰기 권한이 없고 조회가 반복될 수 있다.
- **Constraints**: 기존 운영 계약과 승인된 보존 범위를 지킨다.
- **Decision**: 실행기가 제한된 집계를 남기고 관리자만 읽는다.
- **Rationale**: 디스크 반복 검사와 정보 노출을 피하고 미측정과 실패를 구분한다.
- **Trace**: FR-4, AC-6~7, src/entities/admin/store.server.ts
- **Evidence**: 위 경로와 현행 계약을 대조했다. 아래 검증 결과를 참조한다.

- **Implementation Evidence**: /api/admin/retention 및 대시보드. PG17.10 API 8·DB 14 통과, 1280·390px 화면과 권한 회수·일반·비로그인 404, 읽기 전용, 장애·회복·미측정·5분 초과 확인. DB 10,065,587B, 경기 245,760B, 파일 2,357B 표본 일치. [데스크톱](artifacts/1280-reasons.png) · [모바일](artifacts/390-normal.png) · [오래된 측정](artifacts/390-stale.png) · [미측정](artifacts/390-empty.png) · [오류](artifacts/390-error.png).
- 성능 원본의 CommonJS 스크립트는 바이트를 보존한 문서용 .txt로 두고 복원 명령을 명시했다. 전체 lint 재실행, typecheck·build·diff 통과. 기존 Edge Runtime 경고 7건.

## D003: 테스트 서비스 단발 초기화 (2026-12-16)

- **Context**: 사용자가 이번 배포 시에만 신규 게임으로 시작하도록 요청했다.
- **Constraints**: 기존 운영 계약과 승인된 보존 범위를 지킨다.
- **Decision**: 오프라인 도구와 고정된 완료 기록을 사용하고 일반 기동과 분리한다.
- **Rationale**: 배포 재시도나 프로세스 중단으로 새 계정이 다시 삭제되는 위험을 낮춘다.
- **Trace**: FR-5, AC-8, scripts/runtime/init.ts 및 runtime-deployment.md
- **Evidence**: 위 경로와 현행 계약을 대조했다. 아래 검증 결과를 참조한다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27cbd-fdac-7db2-9ab5-c7ce4c188919 (Fermat the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: 1e13b8fdc55dcfce267d89a592e5b091f434666947c3b087cd4367741a77ca2b
- Reviewed Plan Hash: a0dc4954f2762b3ad62072aee34a6b3ee6bb990d7975a3c9891638144963ab4c
- Evidence: plan.md 45·96·98~102·111행의 실패 주입과 독립 검증 부족. 검수 대상 두 해시 일치.
- Remediation: 순환·편성·정산, 전원 탈락 중복 지급, 파일 삭제 전 소유권 상실 및 오프라인 복구 중 가입 차단과 격리 파일 제거 검증을 추가했다. 검수 한도 1회로 수정 후 계획은 재검수하지 않았다.

- **Implementation Evidence**: scripts/runtime/reset-test.ts 및 reset-volume.ts와 tests/retention-reset.test.ts. 격리 PG17 통합 1건과 Linux 실행 검증 통과. 잘못된 대상·세션·중복·구 스키마 거절, 이동·트랜잭션·정리 단계 중단과 SIGKILL 전후 가입·편성 차단, 재시작 복구와 격리 자료 제거, 기본 12종·제어 이력 유지, 기존 쿠키 거절·동일 식별자 신규 계정·잔액 0과 첫 경기 1, 재실행 시 새 자료 보존을 확인했다. lint·typecheck·diff 통과. 실제 테스트 서버 초기화 및 외부 OAuth는 이번 배포 시 별도 진행한다.

### Feature Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27ce9-b942-7352-b79d-3bc605263e99 (Jason the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Base SHA: 6a8dd9d8d11abd7531ceb58c30caf267241b0902
- Pre-PR Reviewed Head: 998f9c56e4d6a64e8ff0215993422c578bea55a1
- Pre-PR Reviewed Tree: 5860130fda49339eaa7b36c8c1aa8f466e5bcc98
- Evidence: data-retention.ts 18~28,118~122행의 지급 상태 대조 누락과 파일 처리 중 전역 잠금, replay-retention.ts 46~58,78행의 ENOENT 처리, 측정 코드와 D001 링크 누락. 성능 수치 재계산 및 diff 검사 일치.

- Remediation: 순위별 배율로 지급액과 환불·승패 제약, 원장을 대조한다. 매 파일 삭제 직전에 권한을 확인하고 전이 잠금을 해제한 뒤 I/O를 실행한다. 디렉터리 검사 중 ENOENT는 해당 경로만 건너뛴다. 측정 구현의 커밋과 HTML 근거 링크를 보강했다.
- Verification: 신규 격리 PG17에서 지급 누락·다른 세션의 전이 잠금 즉시 획득 포함 5건, 사라진 임시 디렉터리 포함 파일 검증 23건, typecheck·lint·diff 통과.
- Residual risk: 검수 상한 1회로 수정 후 트리는 독립 재검수하지 않았다. 권한 확인 후 이미 시작된 파일 작업은 취소할 수 없다. 성능 표는 01 작업 측정이며 마지막 보호 검사 추가 후 전체 부하 측정은 반복하지 않았다. 외부 서비스와 실서버 초기화는 미실행이다.
