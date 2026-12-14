# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: actions-runtime-publish 결정 (2026-12-14)`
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

## SC-01: GitHub 배포 권한을 사용할 위치

- **Status**: RESOLVED
- **Question**: 운영 서버에 별도 저장소 쓰기 토큰을 두어야 하는가?
- **Options**: 관리자가 직접 게시하면 독립 실행이 가능하고, Actions에서 게시하면 별도 장기 쓰기 토큰이 필요 없다.
- **Recommendation**: Actions 작업 권한을 사용하고 중단 시 기존 복구 절차로 이어간다.
- **Answer**: 사용자는 RUNTIME_GIT_TOKEN의 용도를 확인한 뒤 작업용 토큰으로 이전하는 제안대로 수정을 요청했다.
- **Decision**: 조회, 게시 및 복귀 시 GitHub 권한을 Actions 안에서만 사용한다. 관리자의 영속 상태와 경기 경계는 유지한다.
- **Spec Refs**: US-1, FR-1, FR-2, FR-3, AC-1, AC-2, AC-3

[배포 흐름 비교](artifacts/change-report.html)

## D001: actions-runtime-publish 결정 (2026-12-14)

- **Context**: 관리 서비스가 배포 브랜치 쓰기와 복구까지 수행해 상시 저장소 권한이 필요하다.
- **Constraints**: 기존 경기 경계, 최초 설치, 재시도, 이전 정상 이미지 복귀 및 단일 관리자 유지.
- **Options**: 관리자에 장기 자격을 유지하거나 작업 토큰을 전달하거나 작업이 제한된 Git 요청만 직접 처리한다.
- **Decision**: Actions 안에서 Git 처리를 끝내고 관리자가 기존 저널을 소유한다. 작업별로 한 번만 유효한 응답을 받아 기존 제어기를 이어간다.
- **Rationale**: 작업 토큰을 외부에 전달하지 않고 현재 배포 순서와 DB 검증을 재사용한다.
- **Trace**:
  - **DOING 시작 시점**: Git 포트와 배포 상태를 분리하면 기존 경주 전이 검증을 재사용할 수 있다.
  - **DONE 전 확정 시점**: 게시 전후 및 이력 대조로 중복 처리 방지 확인
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: 태스크 코드 체크포인트 참조
  - **PR**: 로컬 통합
  - **Test/Log**: tasks.md 검증 기록 참조
- **Consequences**: 러너가 종료되면 후속 Git 작업에 recover 실행이 필요하다.

## Plan Review Round 1/1

Done · changes_requested · Mencius 01a2746e-9eda-7b61-875a-a536aaafbc0e (GPT-6, inherit, high, onUnavailable inherit). nl -ba로 spec.md 및 plan.md 전체 검토, Node 정규화 해시 재계산 일치.
Reviewed Spec Hash 0bd3bc1cb035c030f2c3df674662ca771b41ef09e2b9d7656e2640f6f78dcd1d
Reviewed Plan Hash 5d2b83997d4d230c03aae06c182d097b00a761749b79f19cdde519143b230157

AC-1 작업 격리와 로그 검사, AC-2 DB 및 마감 경계값, AC-3 단계별 중단 시 호출 횟수 명시 필요.
검증 계약에 세 항목을 보강했다. 최종 라운드 이후 변경으로 재검수하지 않으며 실제 환경 승인과 DB 경계는 로컬 대역만으로 완전히 검증되지 않는다.

## 구현과 검증

Aristotle 01a27470-97f6-7de0-8d58-49a2561177a2. 배포 검사 23건과 경기 검사 324건 통과. 합성 환경 docker compose config, build:init, Actions 조건 80개 조합 및 운영 문서의 관리자 설정 12개 대조 완료. 게시 직전 중단 후 1회, 게시 직후 중단 후 추가 0회, 충돌 시 배포 0회. 응답 유실 후 중복 요청 없음. DB 시점은 기존 검사와 시계 대역을 사용했다. 주 에이전트가 전체 8개 명령 통과 및 변경 파일 대조를 확인했다. 원격 배포는 별도 진행한다.

## Feature Review Round 1/1

Hilbert 01a2747a-e2d8-7c82-a3e0-ddfa9c28fd80 (inherit, high, onUnavailable inherit). Done, changes_requested.
Pre-PR Reviewed Base 529194846191b2cf0c992dc925243a63321d6535
Pre-PR Reviewed Head 5b1974f78ed643bd8b0d87529bfb6d93a022218c
Pre-PR Reviewed Tree d28892f739aeb283f77294a316ed9d54483cf8df

git diff --check 및 배포·런타임 27건 통과. 대역 검증에서 대기 중 main 갱신 시 SWITCHING에서 HOLD, 복귀 retry 중 DB 단절 시 failed가 남아 recover 거절을 확인했다.

### 최종 라운드 조치

각 switch 직전 main을 확인하고, 예약·교체 이후에는 같은 이력의 고정 소스만 계속 진행한다. failed가 남은 HOLD는 retry로 재개한다고 명시했다. 추가 회귀 3건을 포함한 배포 26건, 경기 327건 및 전체 8개 검사 통과. 미해결 지적 없음. 검수 대상 이후 변경은 라운드 제한에 따라 별도 재검수 없이 로컬로 검증했다. 원격 서비스와 실제 DB 장애는 재현하지 않았다.
