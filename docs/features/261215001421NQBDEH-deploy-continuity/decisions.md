# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: deploy-continuity 결정 (2026-12-15)`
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

[배포 전환 비교 보고서](artifacts/change-report.html)

## SC-01: 공개 경로 확인 지연

- **Status**: RESOLVED
- **Question**: 외부 확인만 실패하고 내부는 정상일 때 언제 편성을 재개할까?
- **Options**: 확인까지 보류하면 조기 개시를 막지만 운영 중단이 길어질 수 있다. 30초 후 내부 정상 기준으로 재개하면 가용성을 높이지만 접속 지연 위험이 있다.
- **Recommendation**: 확인까지 보류하고 30초부터 운영 경고와 자동 재확인을 유지한다.
- **Answer**: 사용자 응답 AA 중 첫 번째 A. 외부 접속이 확인될 때까지 보류하고 30초부터 운영 경고와 자동 재확인을 유지한다.
- **Decision**: 공개 도메인에서 새 버전이 확인될 때까지 다음 편성을 막는다. 30초는 경고 시점이며 시간 경과만으로 개시하지 않는다. 확인 후 60초를 부여한다.
- **Spec Refs**: FR-2, AC-3

## SC-02: 미확정 베팅

- **Status**: RESOLVED
- **Question**: 원 요청의 접수 기록이 없을 때 다시 제출할까?
- **Options**: 조회 전용 후 사용자가 재시도하거나 같은 계정과 경기·내용·키로 마감 전에 한 번 자동 재전송한다.
- **Recommendation**: 자동 조회만 수행하고 미접수 시 사용자가 결정한다.
- **Answer**: 사용자 응답 AA 중 두 번째 A. 접수 여부만 자동 확인하고 미접수 시 사용자가 재시도를 결정한다.
- **Decision**: 자동 재전송을 금지한다. 동일 계정과 원 요청의 결과를 복구하고 미접수가 확인된 같은 경기의 마감 전만 수동 재시도를 제공한다.
- **Spec Refs**: FR-2, AC-4

## D001: 배포 중 공개 조회와 다음 편성 분리 (2026-12-15)

- **Context**: 활성 실행기와 공개 라우팅 대상이 달랐던 구간에 현재 경기 조회가 실패했다. 베팅 응답은 화면 전환 때 유실될 수 있다.
- **Constraints**: 추가 서버 없이 단일 실행기, 비활성 준비 거부, 정산과 표시 시간, 원 요청 중복 방지를 유지한다.
- **Options**: 고정 지연은 공개 접속을 입증하지 못한다. 준비 자체를 공개 확인에 묶으면 이전 컨테이너 종료를 기다리며 교착된다. 활성 준비와 공개 조회, 신규 편성 허가를 각각 검사할 수 있다.
- **Decision**: 이전 서비스의 제한 조회와 새 서비스의 엄격한 준비를 구분하고 공개 확인은 신규 편성에만 적용한다. 베팅은 지갑 잠금과 원 요청 영수증을 조회하고 자동 전송하지 않는다.
- **Rationale**: 새 버전으로의 라우팅을 허용한 뒤 경로가 확인되어야 베팅 시계를 시작할 수 있다. 베팅 의사를 재생하지 않고도 커밋 여부를 대조할 수 있다.
- **Trace**: scripts/runtime/gateway.ts의 일괄 거부, store.ts의 편성 직렬화, controller.ts의 갱신, betting/store.ts의 계정별 영수증을 검토했다. 사용자 선택 SC-01·02와 2026-12-15 스펙 승인 A를 반영했다.
- **Evidence**: [운영 재배포 관찰](artifacts/performance/production-before.log), [검증 계약](plan.md#verification-contract)
- **Consequences**: 첫 이행 때 구 이미지에는 제한 조회가 없으며 외부 확인 장애가 오래가면 다음 편성이 지연된다.

### Performance Evidence

운영 dfc3ea3 한 번의 관찰에서 current 503 세 건, SSE의 2라운드 개시 시각과 첫 HTTP 200의 서버 시각 차이 2.320초. 별도 시간 초과 한 건은 이 기록의 집계 밖이다. 운영 관찰은 문제의 근거로만 사용한다. 아래 로컬 전후 비교는 [동일 조건 측정 절차](plan.md#검증-실행)를 따른다.

## Plan Review Round 1/1

Done · changes_requested · Codex plan_reviewer McClintock 01a27716-0ce2-74f3-8f20-a4c2cc19e231 (inherit, high, onUnavailable inherit). 지정 워크트리에서 pwd, wc -lc, nl -ba, sed, perl, shasum -a 256 실행 성공. 상태와 검수 메타데이터 제외 후 두 해시 일치.
Reviewed Spec Hash f511ba0438d6daaa50cde5ce2936be0026859de3969e3e5632cb5e64aa0ddcbe
Reviewed Plan Hash 8a209dae5e3b0b6f3c54aef452d8c9446f6833a4fbe9a4fb44929bbcb9ccdad3

공개 확인 대기 중 활성 버전의 사용자 쓰기 통제와 변경 0건 판정, HTTP·SSE 수렴 및 결과·취소 15초와 미정산 검사, 저장 차단 시 새로고침 복구, 장애·원복별 소유권과 편성 검증을 요구받았다. Plan 아키텍처와 장애별 판정에 반영했다. sessionStorage 차단 시 같은 탭의 히스토리 상태로 복구하고 두 저장 경로가 모두 실패하면 발송 전에 알린다. 한도 1회 이후 수정한 계획은 재검수되지 않았으며 실제 라우팅 경합과 브라우저 복구는 구현 검증 전이다.

#### 구현 전 로컬 기준선

2026-12-15 721faf2, Docker Desktop 28.5.1 arm64, PostgreSQL 17 Alpine 매회 초기화, 동일 소스에 40자리 십진수 1과 2를 각각 SOURCE_COMMIT으로 넣어 로컬 이미지 A/B를 만들었다. [측정 스크립트](artifacts/performance/measure.mjs)를 프로젝트 루트에서 두 테스트 이미지 환경변수 RUNTIME_TEST_IMAGE_A와 RUNTIME_TEST_IMAGE_B를 설정한 뒤 node --input-type=module 표준 입력으로 실행했다. [원자료](artifacts/performance/before.jsonl)는 각 요청 시작 오프셋 ms, 경로, 상태, 본문 길이, 소요 ms, 현재 경기 단계를 담는다. 준비 이후 이전 프록시를 5초 유지하고 다음 경기 개시 15초 후까지 관찰했다. 결과 단계 진입은 테스트 시각을 1초 앞당긴 뒤 관찰하므로 이 측정으로 실제 결과 15초 표시를 판정하지 않는다.

- 전환 1~3회 HTTP 503 건수는 15/93, 18/90, 18/90이다. 합계 51/273 (18.68%). 나머지 222건은 200. 시간 초과 0건. 첫 결과 표본부터 라우팅까지 19,735 / 19,671 / 19,468ms. 60,000ms 창이 열리고 경로 전환 직후 DB 조회까지 5,081.746 / 5,085.381 / 4,969.913ms가 지났다. 이는 전체 운영 트래픽 오류율이나 실제 사용자별 손실이 아니다.
- 01 시작. 게이트웨이의 일괄 차단이 먼저 해결할 대상이다. 이후 활성 버전과 공개 경로 확인을 독립된 조건으로 검증한다.

#### 01 검증 기록
게이트웨이 제한 모드와 루프백 /api/runtime/ready/traffic 분리, 안내 및 복귀 구현. DATABASE_URL 비운 상태에서 pnpm test:race 303건, pnpm lint, pnpm typecheck, pnpm build:init, pnpm exec next build, git diff --check 통과. Next 정적 청크 39개 GET·HEAD 대조 성공. Edge Runtime 경고 7건. 02에서 publicPending을 실제 DB 대기에 연결하고 두 이미지에서 검증한다.

#### 02 검증 기록
공개 확인 시각과 경고를 0017 추가형 마이그레이션에 기록하고 실행기 소유권·편성·라우팅 검사를 분리했다. pnpm test:race 304건, 격리 PG17 마이그레이션 및 runtime-db 4건, lint·typecheck·git diff --check 통과. Docker 두 이미지와 node scripts/runtime/verify.mjs, Chrome 네 탭에서 15초 표시, SSE와 원장, 29초 경고 없음·30.128초 한 번·재시작 후 42초까지 보류와 해제 후 단일 60초 창을 확인했다. 최초 혼합 교체는 이전 이미지에서 503이 남는다. 03은 접수 기록과 원장 일치를 기준으로 조회 복구를 검증한다.

#### 구현 후 로컬 측정

2026-12-15, be9d80b (1cb3666과 03 구현)을 함께 빌드한 arena-nqbdeh-after:a 및 :b로 동일 스크립트, 호스트, PG17, 요청 주기·제한과 예열 조건을 사용했다. 검수 전 테스트용 SHA는 4와 5로 끝나는 별도 40자리 값이다. [사후 원자료](artifacts/performance/after.jsonl)와 [측정 스크립트](artifacts/performance/measure.mjs) 참조. Docker Desktop의 컨테이너 루프백 중계기는 신규 외부 확인 요청을 테스트 프록시에 연결하기 위해 추가했다. 프록시는 준비 후 5초간 기존 쪽에만 요청을 보내다 새 쪽으로 교체한다. 실제 서비스에서 동시 분산될 때와 차이가 있다.

- 오류 0/111, 0/111, 0/108. 홈·경기장·현재 각 110건 모두 HTTP 200, 빈 응답과 시간 초과 0건. 503 비율 18.68% → 0%, -18.68%p, 상대 감소율 100%. 시간 초과는 전후 0건으로 상대 변화 N/A. 실제 운영의 개선율은 미측정이다.
- 전환까지 20,404 / 20,498 / 20,046ms로 중앙값 19,671 → 20,404ms (+733ms, +3.73%). 편성을 기다리는 시간만큼 관측 표본 수도 달라졌다. 개시 뒤 첫 DB 관찰까지 85.810 / 84.016 / 34.342ms, 세 번 모두 베팅 창 60,000ms. 관측값은 SQL 조회 간격과 요청 지연을 포함한다.
- 별도 Chrome·Docker에서 공개 확인을 막아 지연 경고 한 번(30.251초), 42초 보류, 재시작과 원복·거절 및 재확인, 10개 파일 해시 보존을 확인했다. 운영 전환과 최초 혼합 이미지의 오류 0건은 주장하지 않는다.

#### 03 검증 기록
pnpm test:betting 4건과 격리 PG17 pnpm test:betting:db 25건, 전체 8명령, git diff --check 통과. 첫 이미지 빌드와 SSE 통합 검사 중 시간 초과가 있었고 동일 검사 재실행 통과. 실제 Chrome 및 Docker node scripts/runtime/verify.mjs 최종 성공. 청크 누락 시 자동 갱신 한 번, 가시성 이벤트 주입으로 숨김 복귀, 저장 차단 POST 0, ALL-IN 40P 응답 유실 시 자동 POST 0·수동 1·영수증 및 차감 각 1건, 계정 변경 및 마감 후 재시도 차단. 실제 외부 서비스 교체는 미실행.

## Feature Review Round 1/1

[독립 검수 기록](artifacts/feature-review.json) · Poincare 01a27749-4b38-7f42-bb41-08beba48bebb (inherit, high, onUnavailable inherit). Done, changes_requested.
Pre-PR Reviewed Base dfc3ea31d7fad05258cd2457822ba3c81cd08c34
Pre-PR Reviewed Head be9d80b3d0c145efd46f56ffb0207fe444dd5525
Pre-PR Reviewed Tree c0720990fbefe66e5cc39f8a1f5bd39e94a9eef8

### 수정 결과 및 잔여 위험

- F01. 요청을 허용한 뒤 전환될 수 있어 업무 DB 연결의 웹 ID를 확인한다. 보호 테이블의 쓰기 문장 시작 시 배포 포인터와 세대를 공유 잠금으로 확인한다. 활성 이력이 있는 기존 웹의 늦은 UPDATE와 공개 대기 중인 새 웹의 UPDATE 거부를 격리 PG17에서 검증했다. 런타임 DB 4건 통과. 첫 적용의 구 이미지에는 이 식별 기능이 없다.
- F02. 완료된 공개 검사 결과를 DB 대기 전에 지역 변수로 옮겼다. 대기 중 도착한 결과를 지우지 않고 다음 주기에 검사한다.
- F03. 영수증 확인 뒤 같은 계정의 지갑 스냅샷을 성공적으로 갱신해야 티켓을 지운다. 브라우저 테스트 스크립트의 누락된 async를 고친 후 Chrome에서 해당 읽기를 한 번 추가로 실패시켜 재조회와 자동 POST 0건, 40P 한 번 차감을 확인했다.
- F04. [양쪽 동시 요청 6건 및 지연 검증](artifacts/performance/verification.log), [최초 혼합 교체](artifacts/performance/mixed.log), [혼합 검사 스크립트](artifacts/performance/mixed.mjs). before:a에서 fixed:b로 교체 시 이전 홈 503, 새 홈 200, 확인 후 2라운드 60초. 기존 로그의 후행 공백만 정리했다.
- 검수 후 대상 트리가 변경됐고 1회 한도에 따라 추가 독립 검수는 하지 않았다. 잔여 위험은 최초 구 버전의 일시적 오류와 운영 프록시·경로 확인의 차이다. 인증된 신규 동작은 정상 복귀까지 거절할 수 있다. 실제 운영 배포는 별도다.

### 최종 재측정

[최종 표본](artifacts/performance/final.jsonl)은 위와 같은 방식으로 검수 수정본을 arena-nqbdeh-fixed:a 및 :b (빌드용 1, 2)로 측정했다. 세 회차 각 108건 중 5xx·타임아웃·빈 응답 모두 0건. 합계 0/324, 기준선 51/273에서 -18.68%p, 상대 감소 100%. 시간 초과는 기준선도 0건이라 상대값 N/A. 경로 전환까지 19,311 / 19,375 / 19,616ms, 중앙값 19,375ms (기준선 대비 -296ms, -1.50%, 단일 호스트 변동 범위로 속도 개선을 단정하지 않음). DB 첫 확인까지 개시 후 40.442 / 86.068 / 44.676ms, 창 길이는 모두 60,000ms. 외부 확인이 늦어지면 그만큼 대기 시간이 늘어난다.

검수 수정 후 전체 8개 명령 재실행 통과. git diff --check로 기본 브랜치부터 검증했다.
