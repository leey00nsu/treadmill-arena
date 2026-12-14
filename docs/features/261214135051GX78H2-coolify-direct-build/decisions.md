# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: coolify-direct-build 결정 (2026-12-14)`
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

## SC-01: 배포 이미지 빌드 위치와 교체 시점

- **Status**: RESOLVED
- **Question**: 서버가 저장소에서 직접 빌드하고 진행 중 경기가 끝난 후 교체할 것인가?
- **Options**: 외부 이미지 배포는 빌드 부하를 분산하지만 별도 인증이 필요하다. 직접 빌드는 운영 구성이 단순해지고 빌드 중 서버 자원을 공유한다.
- **Recommendation**: 직접 빌드 후 경기 경계에서 인계한다.
- **Answer**: 사용자는 Coolify 직접 빌드로 변경하고 경기 종료 후 안전하게 배포 가능한지 확인해 달라고 요청했다.
- **Decision**: 서버 직접 빌드와 경기 종료 후 인계에 한정하며 현 경기 처리 및 복구 기준을 보존한다.
- **Spec Refs**: US-1, US-2, FR-1, FR-2, AC-1~4

[변경 전후 비교](artifacts/change-report.html)

### 현재 동작 근거

[배포 작업 소스 v4.7.10](https://github.com/coollabsio/coolify/blob/v4.7.10/app/Jobs/ApplicationDeploymentJob.php) 938·990~1025·3782행에서 사전 명령이 빌드 전에 실행되고 Compose 방식은 기존 컨테이너부터 종료한다. 1490~1527·3350~3403·3476~3555·6067~6093행에 따라 Dockerfile 배포는 호스트 포트 매핑, 고정 이름·IP, 미리보기 등을 배제하고 상태 검사를 활성화해야 한다. 기존 앱의 상태 검사는 꺼져 있다. 기본 5초 간격 10회로는 5분 대기를 수용할 수 없다. 이 조건은 운영 설정에서 별도로 확인한다.

기존 main에서 pnpm exec tsx --test tests/race-runtime.test.ts 4건 통과. 경주 단계, 14999ms 및 15000ms와 미정산 차단 검증이다. 실제 두 컨테이너의 동시 인계와 원격 롤링 배포는 미검증이다.

## D001: 직접 빌드와 격리 (2026-12-14)

- **Context**: 별도 이미지 다운로드가 운영을 막는다.
- **Constraints**: 운영 데이터 보존과 중복 실행 차단.
- **Options**: Compose 선종료, Dockerfile 롤링
- **Decision**: 하나의 이미지 안에서 웹과 실행기 자식을 감독하고 웹 쓰기를 차단한다.
- **Rationale**: 빌드 성공 후 후보를 준비시키고 기존 컨테이너를 보존한다.
- **Trace**:
  - **DOING 시작 시점**: 빌드 성공 후 후보를 준비시키고 기존 컨테이너를 보존한다.
  - **DONE 전 확정 시점**: 두 이미지의 웹·실행기와 DB 전이 대조 완료. 아래 구현 검증 참조.
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: 태스크 구현 커밋 참조
  - **PR**: 로컬 통합
  - **Test/Log**: [테스트 실행 기록](tasks.md#테스트-실행-기록)
- **Consequences**: 롤링 업데이트 조건과 기동 예산을 운영 설정에서 확인해야 한다.

## D002: 인계 권한 (2026-12-14)

- **Context**: 기존 관리자가 없는 상태에서 두 버전이 겹친다.
- **Constraints**: 운영 데이터 보존과 중복 실행 차단.
- **Options**: 종료 신호에 의존, DB 직렬화 및 세대 검증
- **Decision**: DB의 기존 경기 경계 조건과 고유 실행 권한을 결합한다.
- **Rationale**: 같은 커밋 재배포와 늦은 응답도 구분해야 한다.
- **Trace**:
  - **DOING 시작 시점**: 같은 커밋 재배포와 늦은 응답도 구분해야 한다.
  - **DONE 전 확정 시점**: 두 이미지의 웹·실행기와 DB 전이 대조 완료. 아래 구현 검증 참조.
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: 태스크 구현 커밋 참조
  - **PR**: 로컬 통합
  - **Test/Log**: [테스트 실행 기록](tasks.md#테스트-실행-기록)
- **Consequences**: 롤링 업데이트 조건과 기동 예산을 운영 설정에서 확인해야 한다.

## Plan Review Round 1/1

Done · changes_requested · Nietzsche 01a274d5-c095-74a3-a337-306114c41ef1 (inherit, high, onUnavailable inherit). nl -ba, shasum 및 Node crypto로 검토한 두 문서의 해시 일치. 최초 전환과 실제 요청 차단, 이전 이미지 복귀, 시간·자원 한도 검사를 보완한다.
Reviewed Spec Hash bbd9fe9230e299c76da50bff008bf4373894d129cb5b6458e82d40611265c8c7
Reviewed Plan Hash 77d39627dc76c36d08913d942654e25c12b0660f9422b5935933275c8e76ca15
최초 설치 전제와 기존 구성 복귀, 실제 HTTP 및 SSE, 두 이미지 복원, 자원 실패 및 예산 판정 항목을 추가했다. 검수 한도 이후 변경으로 추가 검수 없이 구현 검증한다.

## 구현 검증

Planck 01a274d7-225e-7932-a8f4-b12de75fb4cb. 빌드와 typecheck, pnpm test:race 303건 및 전용 PostgreSQL 17 마이그레이션 후 pnpm exec tsx --conditions=react-server --test tests/runtime-db.test.ts 4건 통과. 초기화 재실행 후 12종, 첫 경기 하나 확인. 주 에이전트가 전체 8개 명령, git diff --check와 운영 설정을 대조했다.

Docker Desktop arm64, PostgreSQL 17.10, 격리 네트워크와 임시 볼륨. docker build --build-arg SOURCE_COMMIT=<서로 다른 40자리 테스트 SHA> -t <이미지> . 두 번 실행 후 RUNTIME_TEST_IMAGE_A, RUNTIME_TEST_IMAGE_B를 지정해 node scripts/runtime/verify.mjs 실행. 개발 중 자식 환경 타입 오류를 보완해 두 빌드 통과. 최초 검사에서 전광판 워커 생존과 주문 시작을 혼동한 부분을 수정해 ACTIVE와 잔여 시간을 함께 기다렸다. 검사 재실행에서 잘못된 설정·빌드·마이그레이션 실패, 후보 종료와 만료, 미정산 지연, 인계 중 강제 종료와 복귀, 구 컨테이너 종료 후 직전 이미지 복원, DB 중지와 재개, SSE 재접속, 환급·지급·업적과 24시간 보존을 확인했다. 전광판 검사 수정 후 ESLint 통과. 실행 이미지의 동작 코드는 변경하지 않았다.

별도 동일 이미지 두 컨테이너에 테스트 베팅 5P와 10P를 배치했다. 대기 중 기존 HTTP와 SSE, DB의 1라운드가 일치했고 후보 current는 503이었다. finished_at에서 switching_at까지 15.393초, WON 15P와 LOST 0P, 다음 경기 하나를 확인했다. 이전 컨테이너 종료와 현 컨테이너 강제 종료 뒤 다른 이미지로 재개한 2라운드 ID와 원장 세 행, 리플레이 SHA256 db6075d7d1be03869a2a1bc5bde17082eee882f89c4a2a7970c6ead38d792a3b가 일치했다. 소요 시간은 해당 경기 관찰값이며 목표 성능 수치가 아니다. 실제 Coolify 라우팅 및 운영 용량은 미확인이다.

## Feature Review Round 1/1

[독립 검수 기록](artifacts/feature-review.json) · Aquinas 01a274ed-afe2-73d2-a283-f92158afb539 (inherit, high, onUnavailable inherit). Done, changes_requested.
Pre-PR Reviewed Base 754dabce4947036babb6e74e9db461df75f1db24
Pre-PR Reviewed Head 6474a560964f31e6bea6d274a31ed306d0b29f04
Pre-PR Reviewed Tree 1262d8f786843269fdeda7324284b0a05f59c736
활성화 뒤 신호 만료와 경합 후보 재시작 모의 검증에서 복구 및 지연 인계 문제가 재현됐다. 인증 설정 검사와 운영 복구 안내도 보완한다.

### 검수 후 수정과 잔여 위험

- F01. 활성 버전의 DB 준비 상태와 실제 실행기 ID, 볼륨 검사를 확인한다. 20초 연속 실패하면 감독자가 자식을 회수하고 두 잠금을 놓는다. 실행기를 SIGSTOP한 통합 검사에서 이전 버전이 같은 4라운드로 복귀하고 원장이 일치했다. 감독자까지 정지하면 잠금을 강제로 뺏지 않으므로 운영자 개입이 필요하다.
- F02. 최초 세대와 거절 기록을 컨테이너에 보존한다. 경쟁 후보 거절 후 다른 후보를 종료하고 거절된 컨테이너를 재시작해도 CANCELLED가 유지됐다.
- F03. 인증 비밀값의 공백 제거 후 길이와 HTTPS 원점을 검사한다. 로컬 검증의 127.0.0.1만 HTTP를 허용한다. 구글 ID 누락, 공백 32자, 외부 HTTP 주소 모두 시작 실패를 확인했다.
- F04. 경기 복구 문서에서 독립 S3만 수동 실행하며 관리형은 전체 컨테이너를 재기동하도록 구분했다.
- 2026-12-14 격리 DB 마이그레이션과 runtime-db 4건, 전체 8개 검증 명령, Docker 이미지 2개 재빌드 및 node scripts/runtime/verify.mjs 재실행 통과. 추가 수정으로 검토 대상 트리가 변경됐으며 최대 1회 정책에 따라 별도 재검수하지 않았다. 미해결 검수 항목 없음. 실서버 프록시, 부하와 OAuth는 로컬 검증에 포함되지 않는다.
