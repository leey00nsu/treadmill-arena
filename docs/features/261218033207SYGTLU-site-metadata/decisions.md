# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: site-metadata 결정 (2026-12-18)`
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

2026-12-18 사용자가 러버덕과 5종 공통 문구를 반영한 비교 시안 및 스펙을 A로 승인했다.

[링크 미리보기 초안](artifacts/change-report.html)

## SC-01: 아이콘 모티프

- **Status**: RESOLVED
- **Question**: 탭과 홈 화면의 대표 아이콘은 무엇으로 할까?
- **Options**: 금색 T는 작은 크기에서 또렷하다. 트로피는 경기 의미가 명확하다. 러버덕은 개성이 강하지만 축소 시 세부가 줄어든다.
- **Recommendation**: 검정 바탕 금색 T와 체크무늬로 기존 로고를 압축한다.
- **Answer**: C. 탭과 홈 화면 아이콘으로 러버덕을 선택했다.
- **Decision**: 기존 러버덕 레이서의 노란 실루엣과 주황색 부리를 작은 크기에서도 구분할 수 있게 한다.
- **Spec Refs**: FR-1, AC-1

## SC-02: 공유 이미지 구분

- **Status**: RESOLVED
- **Question**: 공개 화면마다 대표 이미지를 구분할까?
- **Options**: 공통 이미지 한 장은 관리가 간단하다. 공통 구도에 페이지별 이름과 레이서를 바꾼 다섯 장은 목적지를 구분하기 쉽다.
- **Recommendation**: 페이지별 이미지로 공유 목적지를 구분한다.
- **Answer**: A. 공개 페이지별 이미지 5종을 사용하고 이미지 문구는 모두 “실시간 3D 레이스”로 통일한다.
- **Decision**: 로고·구도·문구를 유지하고 레이서 조합으로 화면을 구분한다. 링크 제목과 설명은 페이지별로 제공한다.
- **Spec Refs**: FR-2, AC-3

## D001: 실행 시점의 공개 주소와 정적 이미지 (2026-12-18)

- **Context**: Docker 빌드와 배포의 공개 원점이 다르고 상점은 정적으로 생성될 수 있다.
- **Constraints**: 호스트 위조 방지, 기존 세션 보호, 오프라인 빌드와 최초 HTML 제공.
- **Options**: 빌드 시 고정, 요청 헤더 기반, 검증된 실행 환경 주소와 미리 만든 이미지.
- **Decision**: 런타임 BETTER_AUTH_URL만 사용하고 불명확하면 URL을 생략한다. 공개 이미지와 아이콘은 원본을 저장소에서 렌더링해 public에 둔다.
- **Rationale**: 배포 주소가 달라져도 카드가 다른 호스트를 가리키지 않으며 브라우저나 인증 없이 이미지를 배포할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: 공개 경로별 메타데이터와 정적 파일을 한 작업 단위로 검증한다.
  - **DONE 전 확정 시점**: 서버의 connection 이후 BETTER_AUTH_URL을 읽고 next.config.ts로 최초 head를 보장했다. 정적 파일은 기존 공개 에셋과 Chrome으로 생성했다.
  - **머지 후 확인**: 로컬 통합 시 결과 트리와 테스트를 대조한다.
- **Evidence**:
  - **Commit**: 37fcd9a
  - **PR**: 로컬 squash
  - **Test/Log**: [시각 검증](artifacts/change-report.html#verified) 및 tasks.md 실행 기록. 아래의 프로덕션 응답으로 검증했다.
- **Consequences**: 상점 메타데이터는 요청 시 계산하며 아트 변경 후 파일을 다시 생성해야 한다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex Plato 01a2873f-cccd-77c3-bdce-5840fd970ee1 (inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: 61fa24f44611fa831a3156177b0582673adb07ec8ae46c76713c17f3aeea2d06
- Reviewed Plan Hash: fd278f710dd3ed701ee4fc68fdcc0fc14c2da9e969667a64bbf5a8420aaf952c
- Evidence: 두 해시 일치. spec.md 40~70, plan.md 41~110 검토에서 공개 경로 혼동 및 관리자 권한 허용 상태 판정 기준 보강 요청.
- Remediation: 제목·설명·경로·대체 문구 기대표와 보호 경로 정적 선언, 인증 테스트 및 실제 응답 대조 기준을 추가했다.
- Residual risk: 제한 1회에 따라 보완한 계획은 독립 재검수를 생략한다.

### 실행 결과

- 같은 빌드에 공개 HTTPS 원점 2개, 빈 값, http://localhost:3000을 순차 적용했다. 일반·Twitterbot UA로 쿼리와 위조 전달 호스트를 포함해 공개 경로별 40개 응답의 head를 검사했다. 승인된 기대표와 제목·설명·대표 주소·og 및 twitter 카드가 일치하고 누락·로컬에서는 URL과 이미지를 생략한다. 실제 Chrome의 상점 DOM에서도 canonical 1개, 공유 이미지와 두 아이콘을 확인했다.
- 외부 OAuth 없이 격리 PostgreSQL 17과 Better Auth 테스트 세션을 사용했다. 게스트·회원·관리자로 각각 내 프로필·내 업적이 200, 관리자가 아닌 경우 /admin 404, 관리자 200, 두 개발 경로 404다. 15개 응답에서 noindex, 200 응답에서 nofollow, 개인화 값과 공개 카드 부재를 대조했다.
- PNG 6개와 ICO의 무쿠키 HTTP 200, MIME과 크기, 7종 고유성 및 재생성 일치를 확인했다. 실제 서비스 배포·SNS 수집과 DNS 조회는 제외했다. 공개 원점은 운영 설정을 신뢰하며 호스트 표기와 IP 범위를 검사한다.

### Feature Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex Maxwell 01a28749-6cdc-7c72-af53-4e024ad80e38 (inherit, reasoning high, onUnavailable inherit)
- Base SHA: 94ed9b34a90cdd91c0a9d782458125c573df484c
- Pre-PR Reviewed Head: 37fcd9a2e0ef582c42e94707eecb44ca8b2364b3
- Pre-PR Reviewed Tree: cf8855536e147d37fc904dbcdb70e1ecdc8815ff
- Evidence: 지정 문서 6개와 검토 범위 대조, 13개 테스트와 7개 이미지 검사 통과. 이전 TanStack Query 변경은 제외. docs/prd/treadmill-arena-prd.md 386행의 공개 주소 미설정 시 이용 가능 설명은 scripts/runtime/supervisor.ts 81~86행의 기동 필수 조건을 구분해야 한다.
- Remediation: PRD에서 공개 주소 없는 빌드와 실행 중인 Next.js의 메타데이터 대체 동작을 운영 기동 조건과 구분했다. 기존 운영 설정 검사는 변경하지 않았다.
- Verification: scripts/runtime/supervisor.ts 81~86행과 runtime-deployment.md를 대조했다. 원 검수 기록은 5d0abc2에 보존했다.
- Residual risk: 검수 후 변경은 문서뿐이며 독립 검수 한도 1회에 따라 재검수하지 않았다. 미해결 지적은 없다.
