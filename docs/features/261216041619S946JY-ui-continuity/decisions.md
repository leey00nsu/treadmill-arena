# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: ui-continuity 결정 (2026-12-16)`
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

- **Clarification Status**: Complete
- **Clarification Summary**: 기존 공통 효과음 정책을 유지한다. 추가 요청에 따라 비로그인 전용 관중, 홈 좌석 버튼 제거, 연출 배경 제거, 지정 아이콘과 전체 화면 정렬을 AC-9~12에 반영했다. 확대는 보류하고 기본 트랙을 유지한다. 나머지 네 트랙의 벨트 전면 재질과 레일만 변경하며 관중석·배경과 경기 물리를 유지하는 결정을 AC-13~14에 반영했다.

## SC-01: 공통 조작음 정책

- **Status**: RESOLVED
- **Question**: 경기장 밖의 조작음도 기존 경기장 무음과 효과음 설정을 따를까?
- **Options**: 설정 공유 시 이동 후에도 일관됨. 별도 무음 시작 시 사용자가 따로 켜야 함.
- **Recommendation**: 공통 설정을 따르며 경기 중계는 경기장에 한정한다.
- **Answer**: 경기장 설정을 전 페이지에서 공유하고, 전체 무음이나 효과음 0이 아니면 첫 조작부터 재생.
- **Decision**: 공통 음량을 복원해 첫 조작부터 재생하고 음악·중계는 경기장으로 한정한다.
- **Spec Refs**: FR-1, AC-2

## SC-02: 화면상 트랙·레이서 크기

- **Status**: DEFERRED
- **Question**: 경기 물리를 유지한 채 카메라로 어디까지 확대할까?
- **Options**: 여백에 맞춰 최대 12%, 최대 20% 또는 보류.
- **Recommendation**: 홈과 경기장 정면·탑뷰에서 최대 12%로 제한해 가독성과 여백을 확보한다.
- **Answer**: 이번에는 확대 보류.
- **Decision**: 기존 구도와 물리 치수를 유지한다. 이번 변경에서 확대를 제외하고 별도 요청이 있을 때만 재검토한다.
- **Spec Refs**: FR-6, AC-13

## SC-03: 트랙별 테마 범위

- **Status**: RESOLVED
- **Question**: 외형 변경을 트랙에 한정할까, 관중석과 배경까지 확장할까?
- **Options**: 레일과 벨트, 배경 조명까지, 또는 제안만 유지.
- **Recommendation**: 레일 색과 가장자리 무늬를 함께 바꿔 색상 의존도를 낮추고 화면의 다른 정보는 유지한다.
- **Answer**: 1번 범위에서 트랙마다 고유한 표면을 적용하고 미끄러운 트랙은 얼음 텍스처로 표현한다. 추가 확인에서 사용자가 “트랙 기본은 기존의 트랙 그대로 쓰는거임.”이라고 명시했다.
- **Decision**: STANDARD의 검은 고무, 차선, 가장자리 표식과 조명 색·점등 동작은 유지한다. 나머지 네 트랙만 레일·벨트 전체에 재질별 결, 색과 표식을 부여한다. 관중석과 배경 조명은 유지하며 기존 경기 물리는 변경하지 않는다.
- **Spec Refs**: FR-6, AC-13, AC-14

## 추가 변경 조사

- [기존 기본 트랙](artifacts/standard.png)은 64b3815 로컬 프로덕션 빌드에서 모의 STANDARD 편성을 정면 1440×900으로 캡처했다. 기본 트랙을 다시 디자인하지 않으며 stadium.ts의 기존 beltMap과 속도별 레일 동작을 비교 기준으로 삼는다.

- 64b3815 빌드에 고정 모의 우승을 전송하고 400ms 뒤 SVG와 strong의 DOMRect 중심을 비교했다. 320·390·1440px에서 글자 중심이 각각 4·4·4.008 CSS px 위였다. 수평 그룹 오차는 0.008px 이하였다. pixel-effects.module.css의 margin-bottom 8px가 남아 있었다.
- race-lifecycle/audience.ts가 guest에 default를 쓰며 spectators.ts의 alphaTest만으로는 반투명 표현이 불가능하다. audience-layer.tsx의 홈 버튼은 self가 있으면 렌더된다.
- stadium.ts의 벨트 텍스처와 camera.ts 투영은 브라우저 렌더링 경계다. 고정 길이·폭·마찰·콜라이더·리플레이 배율과 분리할 수 있다.
- [추가 비교 시안](artifacts/change-report.html#revision) · [공식 아이콘](https://pixelarticons.com/icon/circle-question/)

## 현행 조사

배포 f092f90에서 비로그인 Chrome으로 상점 → 레이서 → 랭킹 → 경기장 이동. 최상위 문서 요청 누적 1/1/1, RSC 요청 1/2/3, 이전 banner 노드 동일성 false/false/false. 이 관찰만으로 추가 세션 갱신의 지연을 단정할 수 없다. 헤더는 각 화면 소유이며 AuthEntry가 재마운트 시 refresh를 요청할 수 있다. usePixelFeedback의 활성화는 arena 모드에 한정된다. AudienceLayer 좌석은 양의 z-index를 가지며 pixel-effects의 overlay는 명시 순서가 없어 겹침을 확인해야 한다.

[화면 비교](artifacts/change-report.html)

## D001: 공통 헤더·조작음과 화면별 자원의 수명 분리 (2026-12-16)

- **Context**: 일반 이동마다 배너와 피드백 인스턴스를 다시 만든다.
- **Constraints**: 경기장 지갑과 공개 페이지의 세션 경로가 다르고 화면 이탈 뒤 관전 연결이 남으면 안 된다.
- **Options**: 페이지별 상태 복원, 전체 경기장 상시 마운트, 공통 셸과 화면 소유 슬롯 분리.
- **Decision**: 공통 셸이 헤더·설정·조작음을 유지하고 계정 UI와 경기 자원은 해당 화면이 소유한다.
- **Rationale**: 헤더 동일성과 최초 입력을 보존하면서 이전 계정·중계가 남는 위험을 줄인다.
- **Trace**:
  - **DOING 시작 시점**: 경로별 헤더 교체와 경기장 한정 활성화 확인. 브라우저 기준선은 코드 변경 전에 수집한다.
  - **DONE 전 확정 시점**: 헤더 동일성과 SSE 단일 연결, 이전 세션 노출 방지, 첫 입력 음원 시작과 모션 축소를 로컬 Chrome에서 검증했다.
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: 8d96d16, 1cacc05, 8646e78, 465c623, a81536a. 마지막 레이어 변경은 아래 검수 트리 참조.
  - **PR**: 로컬 워크플로우
  - **Test/Log**: 위 현행 조사와 plan.md 검증 계약. 검증 결과와 화면은 tasks.md와 비교 보고서에 기록했다.
- **Consequences**: 포털 초점, 경로별 해제 및 최초 입력 경합을 별도로 검증한다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27d18-b6af-7891-9a59-d5ffab0e2073 (Gauss the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: a2f9333fa9c6d9528139ed69933a455e6977418bda058e6e818399a1f81df6b2
- Reviewed Plan Hash: 4b8fc89943947934749b77d413ce97ce63a2426491fe6a63f28f4cb7fe1f3bb0
- Evidence: 해시 일치. spec.md 32~65행과 plan.md 36~120행 대조. 계정 교체와 복구 중 노출, 거래 응답 유실 이후 중복, 비클릭 키보드와 무음 입력 구분, 로딩 상태의 관찰 기준을 보강해야 한다.
- Remediation: plan.md 실패와 복원 판정 기준에 네 검증 절차와 독립 판정 근거를 반영했다. 최대 1회 검수로 수정본의 추가 독립 검수는 없으며 실행 검증은 구현 단계에 남는다.

### Performance Evidence

- **Requirement / Scenario**: AC-6. 직접 진입·새로고침·홈 이동 후 첫 grid부터 canvas와 준비 문구 해제 후 약 1초까지 헤더, 중계(match), 명단, 하단 탭(모바일 통합 탭)의 뷰포트 경계를 매 프레임 관찰해 변경 시각에만 기록한다.
- **Goal / Guardrails**: 누락 0회, 각 경계 최대 이동 0 CSS px, 중계 준비 전 거래 불가, canvas 표시.
- **Status**: 변경 전·중간·최종 측정 완료.
- **Before Run**: 2026-12-16 13:29~13:31 KST, 895866ee5b99558f5e4e4a7351d2b926bc100fe8, 제품 diff 없음. layout.cjs SHA256 2b6d10c25ebb749619ba941c248c3ef6d628247112a1a6593b0898f1f4acb596.
- **After Run**: 2026-12-16 14:32~14:33 KST. a81536a + git diff src SHA256 e4d723ddd6277226ccfe479070927809d94acfc9276409e61cadd3150db7df71 및 신규 track-help.tsx SHA256 d40a5a55647828da18a73eebc50a9723f082ff072ed680beb0686efc6fbfe2ca. 중간 측정과 같은 layout.mjs.
- **Environment / Workload**: Mac16,10 24GiB macOS 26.5.2, Node 22.23.2 pnpm 10.34.5 Next 16.5.1 PG17, Chrome 159.0.8154.60 headless SwiftShader Playwright 1.61.1. 격리 로컬 DB, 게스트, 동일한 첫 라운드 난투 BETTING 공개 응답. 실제 계산·네트워크 처리량을 측정하지 않는다.
- **Reproduce**: 프로젝트 루트에서 격리 DB로 pnpm db:migrate 및 pnpm db:seed:racers, pnpm build 후 pnpm start -p 3491 -H 127.0.0.1. NODE_PATH에 Playwright 설치 디렉터리를 설정하고 본 문서의 artifacts/performance에서 node layout.mjs > run.jsonl 후 python3 analyze.py run.jsonl. 고정 응답과 SSE를 첫 2초 지연한다.
- **Sampling / Statistics**: 1440×900 및 터치 390×844, 각 진입 방식별 새 컨텍스트 3회, 무워밍업·동시 1, 캐시 비움. 누락은 별도 실패로 보며 존재한 좌표별 최대-최소 중 최댓값을 집계한다. 최초 탐색에서 CSS 모듈 선택자가 잘못됐거나 display:contents 부모를 읽은 예비 실행은 제외했다.

| 지표 / 시나리오 / 통계 | 단위 | 개선 방향 | Before (실측) | After (실측) | 절대 변화 | 상대 변화율 (%) | 개선율 (%) | 목표 / 판정 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 준비 중 영역 누락 / 뷰포트·진입 6조합 합계 | 회 | 낮을수록 | 18/18 | 0/18 | -18 | -100 | +100 | 0 달성 |
| 관찰 가능 경계 이동 / 6조합 각각 최소·중앙·최대 | CSS px | 낮을수록 | 0·0·0 | 0·0·0 | 0 | N/A | N/A | 최종 0 달성. 기존 누락 영역 직접 비교 불가 |

- **Side Effects / Limitations**: 초기 영역이 없다가 나타나는 경우 수치 0만으로 안정적이라 할 수 없다. 서버 응답 속도와 실제 기기 GPU 성능은 측정하지 않았다.
- **Evidence**: [기준 원본](artifacts/performance/before.jsonl), [실행](artifacts/performance/layout.mjs), [입력](artifacts/performance/fixture.json), [집계](artifacts/performance/analyze.py)
- **Conclusion / Follow-up**: 18회 모두 최종 canvas가 나타났지만 중계·패널·탭 자리가 처음부터 유지되지 않았다. 같은 조건의 [최종 원본](artifacts/performance/after.jsonl) 18회에서는 4개 영역이 처음부터 있었고 좌표가 변하지 않았다. 관측한 화면에 한정된 결과이며 전체 페이지 CLS 측정은 아니다.
- **중간 측정**: [05 원본](artifacts/performance/step05.jsonl). 2026-12-16 14:16~14:18 KST, 465c623 + git diff src SHA256 ff48010ba781dfadd14ef3a723f391ee7d1a6dc6cf3af2cc8aea5c1d1a49116a, layout.mjs 9b31ab2727cbfcccf05db8194254232dc2cfc3a039c39752f502cc455b060612. 측정 로직 그대로 모듈 로딩 방식만 createRequire로 변경. 18개 모두 누락 없음, 이동 0px. 거래 브라우저 확인 2건은 결과 출력 뒤 종료가 늦어 직접 종료 후 기록을 확인했다.

### FR-4 수치 정정과 적용 범위

승인본의 급경사 고정 5도는 무버전 편성에만 해당한다. src/shared/replay/track.ts의 legacyPresets와 presets, docs/prd/race-simulation-overview.md의 버전 구분을 대조했다. 현재 버전은 3도이며 경기의 track.startInclineDegrees가 기준이다. 도움말은 해당 버전의 실제 경사·속도·폭을 사용한다. 고정 경사와 트랙별 안내라는 결정은 유지하고 물리 설정은 변경하지 않는다.



### Feature Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27d58-d5a4-7261-b573-5ffe96a3fcda (Raman the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Base SHA: f092f90ade0c06251dd05b0805b1627783422f61
- Pre-PR Reviewed Head: f5f346febfc3489f190c48ffd775242a104ac4d3
- Pre-PR Reviewed Tree: 672c9f4f0be0a9a795a8c8a1b914b99c04212d9d
- Evidence: auth-entry.tsx 73~94, 130~160행 첫 응답 신뢰와 오류 재오픈. arena.tsx 293~294행 배포 안내로 인한 위치 이동. layout.mjs 22~28, 41~43행 그리드 누락과 준비 실패 미감지. 기존 54회 결과와 해시 일치.

- Remediation: PublicAccount는 scope만 전달하고 AuthEntry는 첫 마운트도 쿠키 재검증 후 노출한다. 실패창 닫힘 상태는 재검증이 끝나도 유지한다. 배포 안내는 중계 내부 고정 오버레이로 옮겼다. 측정은 첫 grid 이후 사라진 프레임을 기록하고 표시된 실제 canvas를 기다리며 타임아웃과 미표시를 실패로 판정한다.
- 재현 확인: 로컬 격리 계정 A의 상점에서 도감 RSC 응답을 보류하고 쿠키를 B로 전환했다. 별도 프로필과 지갑 조회로 B를 확인하고 타 탭 변경 알림을 보낸 뒤 응답을 풀어 A 노출 0건 및 B 메뉴를 확인했다. 알림 없이 쿠키만 바꾼 경우에도 도감은 B를 표시했다. 기존 상점은 알림·재확인 전에 A 화면을 유지한다. 로그인 실패 복귀 → Esc → focus → 로그인 재진입에서 창은 저절로 열리지 않고 오류 없이 일반 버튼이 표시됐다.
- 잔여 위험: 한도 1회로 수정된 트리는 독립 재검수하지 않는다. 실제 OAuth·운영 인계는 미실행. 추가 계정 확인 조회가 필요하며 연결이 느리면 메뉴가 대기 상태에 더 오래 머문다.
- 추가 실측: 2026-12-16 14:40~14:42 KST, 5cca1cd + git diff src SHA256 ad5b95f4cf27d69518c09e52f6b4f8a1172c5f492e0bc62a898eec1f50d27fd0. 강화한 layout.mjs SHA256 051080afecb481d2f29ce33887b3ed0560448dfae11acda9cff80dc56712d742. 위와 동일 환경·재현 절차의 [18건](artifacts/performance/strict.jsonl), DRAIN=1 REPS=1 node layout.mjs로 [배포 대기 6건](artifacts/performance/drain.jsonl). 두 군 모두 3D 표시 성공, 누락·중간 grid 공백 0, 각 조합 최소·중앙·최대 0 CSS px. 기존 판정에서는 숨겨진 canvas를 배제하지 못해 추가 측정으로 구분했다. 최초 스크립트의 측정 로직은 f5f346f에 보존했다.



## D002: 관중과 벨트의 표현을 계정 상품·물리와 분리 (2026-12-16)

- **Context**: 게스트와 기본 장착자가 같은 헬멧으로 보여 구분하기 어렵고 기본 외 특수 트랙의 시각적 차이가 작다.
- **Constraints**: 기존 장비와 익명성, SSE 좌석 수, 기본 트랙, 승률과 카메라 배율을 보존한다.
- **Options**: 상품 카탈로그 확장 또는 관중 전용 키 사용. 물리 데이터 변경 또는 프리셋별 표면 표현.
- **Decision**: 비로그인 아바타를 관중 전용으로 제한하고 기존 프리셋으로 네 특수 트랙 표면·레일을 선택한다.
- **Rationale**: 익명 아바타의 획득 경로가 생기지 않고 기존 리플레이를 그대로 표시할 수 있다.
- **Trace**:
  - **DOING 시작 시점**: 64b3815의 관중 및 기본 트랙 경로를 기준으로 한다.
  - **DONE 전 확정 시점**: 관중 전용 키와 70% 불투명도, HUD 정렬·겹침 처리, 화면별 정렬, 프리셋별 표면과 조명 검증 완료
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: 기준 64b3815 → adb38f8, 78f3416, df03b57 및 이 기록을 포함하는 트랙 변경
  - **PR**: 로컬 워크플로우
  - **Test/Log**: [기존 화면](artifacts/standard.png) · [실측 비교](artifacts/change-report.html#verified) · [화면별 정렬](artifacts/alignment.txt). 테스트 계정으로 익명 키 구매·수집·장착 400과 원장 불변 확인. 28장면에서 효과 박스·겹침·경계 이탈 0건. 강제 겹침 12건 별도 검사.
  - 기본 640×256 벨트의 data URL SHA256 c5adc64505f529ac76c4698c744c18021ded35fa2a9b16665b1e478721a1b551가 변경 전과 특수 4종 각각에서 복귀 후 일치했다. 기존 캡처에서 전광판과 이름표 정렬 영역을 제외하고 일치했고 조명 5단계와 0.5m·1.25m 이동의 UV −0.25·−0.625를 확인했다. 교체 9회 모두 텍스처 2·재질 6·지오메트리 6개씩 해제. 고정 리플레이 7개 시점 좌표·탈락 순위 동일. 확률 재측정은 하지 않았다.
  - D001 재검증 2026-12-16 KST. df03b57 + git diff src SHA256 d61093b77576354a6a6102aa708d063e757aef30e402ae376b5ec9722181e8d1 및 track-surfaces.ts SHA256 6bb827e8e31b3f95be1a932adf3c24a598bbacb1d04ea0d697b45949306d46b7. 같은 layout.mjs·로컬 빌드·Chrome 159에서 [일반 18회](artifacts/performance/revFinal.jsonl)와 [DRAIN=1 REPS=1 6회](artifacts/performance/revDrain.jsonl). 모든 조합에서 경계 이동 최소·중앙·최대 0px, 패널 누락 0, 캔버스 표시 24/24. 일반 측정 초반에 테스트 스위트를 병행해 소요 시간 비교에는 사용하지 않는다.
- **Consequences**: 이전 클라이언트에서 알 수 없는 키 처리와 로그인 상태 변경, 라운드 전환 후 기본 복구를 검증한다.

### Plan Review Round 1/1 (추가 태스크)

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27d7c-8ab0-75b1-ac38-6ad2aa743bc1 (Copernicus the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Reviewed Spec Hash: 4ef56be26b238b79aec5374eea6a7dd6b30dca57c21b29fc9c821aecfbd4d35d
- Reviewed Plan Hash: bc8edd1d5b711a82b15133a9dd8d9f913236efc0f5b444230ee4b20baf650431
- Evidence: 해시 일치. spec.md 43~46·70~84행, plan.md 48·112~114·142~145행 대조. 관전 수와 획득 거절, 출발·무승부, 비대칭과 표 정렬 기준, 표면 속도·방향과 기본 복귀의 독립 근거 보강 필요.
- Remediation: 네 항목을 추가 검수 판정 기준에 반영했다. 검수 1회 한도로 바뀐 검증 문구는 추가 독립 검수 없이 태스크에서 실행한다.



### Feature Review Round 1/1 (추가 태스크)

- Status: Done
- Decision: changes_requested
- Reviewer: 독립 Codex subagent 01a27da6-82f0-77b2-8899-eb70a626bbf4 (Euclid the 2nd, model inherit, reasoning high, onUnavailable inherit)
- Base SHA: f092f90ade0c06251dd05b0805b1627783422f61
- Pre-PR Reviewed Head: b6afcd9d75e4f40ead23b4a4d96137aed54b506e
- Pre-PR Reviewed Tree: 9f537285f14512922e9d670786fb9f47ed8a2b11
- Evidence: use-bets.ts 65~79·146~165행 최초 응답 전 계정 전환과 SSE 경합, auth-entry.tsx 89~95·157~161행 포커스 시 로그인 중단, cheers.tsx 82~98행 빈 공간 부재시 충돌, race-lifecycle-overview.md 259행과 authentication-overview.md 3행 불일치. 원본 측정 18회 누락에서 최종 24회 누락·이동 0 재집계, 소스 해시 일치. 읽기 전용 검수로 테스트는 재실행하지 않았다.
- Remediation: 최초 조회 중 재검증이 개입하면 첫 유효 응답에서 스트림을 다시 연결한다. 계정 스냅샷을 숨길 때 게스트 로그인 창은 보존한다. 경기 안내와 겹치고 빈 곳이 없을 때 일반 응원을 해당 프레임에서만 감추고 유효 시간 내 다시 배치한다. 계획 당시 파악하지 못한 공용 문서 두 곳은 검수 범위로 추가해 인증 실패 재조회와 익명 관중 표현을 수정하고 해당 태스크 Docs에 연결했다.
- Verification: 로컬 Chrome에서 첫 베팅 조회를 보류 후 로그인 신호로 SSE 재접속, 지연 도감 응답의 이전 계정 노출 0건, 오류 취소 후 재열기, 상점·경기장의 포커스 및 가시성 전환 중 모의 Google 요청과 실패 메시지 유지 확인. 경기 연출 28건 겹침 0건, 320px에서 말풍선이 공간을 초과하도록 강제한 후 원래 크기로 복구하면 다시 표시됨. lint·typecheck·build·전체 테스트 464개와 docs-audit 통과.
- D001 최종 재측정: 3b8ffae + git diff src SHA256 63316c3f94684f6b66510fd3718d309d1ee6b8ce9102eb7a0938f92fa1761052, D002와 같은 조건, 스위트와 일부 동시 실행. [일반](artifacts/performance/postReview.jsonl) 18회와 [배포 안내](artifacts/performance/postReviewDrain.jsonl) 6회의 6개 조합별 경계 이동 최소·중앙·최대 0px, 누락 0회, 캔버스 24/24.
- Residual risk: 검수 한도 1회로 수정본은 추가 독립 검수 없이 검증했다. Google 외부 인증 완료와 실기기는 미검증이며 자리가 만료 때까지 없으면 일반 응원은 보이지 않을 수 있다.

<!-- lee-spec-kit:workflow-sync sha256:5e494288d783fd3c9be7b033a9f78c7fb4249267690ae65c32beb7e7e02280b3 -->

- 잔여 위험 및 수정 대상: 검수한 b6afcd9 이후 변경된 c6737f57b44aa6a8cfb272e2944aa155a7813b3a (tree 71ebfc27682f717ba6e5c7bfd1afaa9027a9e68e)는 한도에 따라 재검수하지 않았다. 646f058은 공용 문서 두 곳의 대상 목록을 보완했다. 알려진 미수정 지적은 없다.
