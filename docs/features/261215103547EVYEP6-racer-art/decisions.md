# Decisions Log

> Decisions Log 제목을 유지하고 SC 질문과 번호가 붙은 ADR을 구분합니다. ADR 필요 여부는 Plan의 ADR Status에 기록합니다. Plan 검수 전에 실제 D001의 Context, Decision, Rationale을 채웁니다. Feature 완료 전에는 각 ADR에 실제 Trace와 검증 근거인 Evidence를 채웁니다.

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: racer-art 결정 (2026-12-15)`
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

[디자인 및 크기 비교](artifacts/change-report.html)

## SC-01: 조형

- **Status**: RESOLVED
- **Question**: 어떤 분위기로 제작할까요?
- **Options**: 원형을 살린 아케이드 소품 또는 표정과 장식이 있는 캐릭터
- **Recommendation**: 실루엣과 고유색을 살린 아케이드 소품
- **Answer**: 얼굴 없는 아케이드 소품. 원래 실루엣과 선명한 배색, 캔·우유팩 등에 픽셀 그래픽을 사용한다.
- **Decision**: 인위적 표정이나 얼굴은 추가하지 않는다. 러버덕의 눈·부리는 유지하고 캔의 번개와 우유팩의 물방울 등 고유 표식을 살린다.
- **Spec Refs**: FR-1, AC-1, AC-2

## SC-02: 크기

- **Status**: RESOLVED
- **Question**: 경기에서 체격 차이를 얼마나 줄까요?
- **Options**: 수박 0.75m 대비 달걀 0.40m·테니스공 0.44m 또는 0.28m·0.34m
- **Recommendation**: 작은 화면에서도 식별 가능한 0.40m·0.44m
- **Answer**: 게임용 비율로 수박 0.75m, 달걀 0.40m, 테니스공 0.44m를 선택했다.
- **Decision**: 12종에 FR-2의 크기를 적용하고 모델과 충돌체를 함께 조정한다. 작은 화면의 식별성과 동일 시드에서의 경기 변화를 확인한다.
- **Spec Refs**: FR-2, AC-3, AC-4

## SC-03: 이미지

- **Status**: RESOLVED
- **Question**: 카드 이미지를 어떤 방식으로 만들까요?
- **Options**: 동일 모델의 별도 조명 렌더 또는 특징을 과장한 개별 픽셀 일러스트
- **Recommendation**: 모델과 일치하는 투명 렌더
- **Answer**: 직접 만든 3D 모델을 전용 조명·구도로 렌더링해 투명 픽셀 아이콘을 제작한다.
- **Decision**: 경기 모델을 원본으로 삼아 개별 투명 PNG를 만들고 도감과 베팅 패널에서 잘림과 흰 배경 잔여물을 확인한다.
- **Spec Refs**: FR-1, AC-1, AC-2

## SC-04: 밸런스 조정 목표

- **Status**: RESOLVED
- **Question**: 트랙별 강점을 어느 정도 유지하면서 전체 승률과 평균 지급액의 편차를 줄일까요?
- **Options**: 전체 승률 8~16%와 10P당 평균 7~11P 또는 전체 승률 10~14%와 평균 8~10P
- **Recommendation**: 트랙별 선택의 재미를 남기는 첫 안. 양쪽 모두 개별 트랙 고정 강자의 평균 지급액도 확인한다.
- **Answer**: A안으로 하고 레이서와 함께 트랙 물리 설정까지 조정해 달라고 선택했다.
- **Decision**: 신형 전체 승률 8~16%, 원금 포함 10P당 평균 7~11P를 목표로 한다. 다섯 트랙의 상성을 살리고 각 레이서가 적어도 한 트랙에서 균등 승률 이상인지 확인한다. 고정 경사, 가속, 지급표와 구 경기 스냅샷은 유지한다.
- **Spec Refs**: FR-4, AC-6

## SC-05: 연장전 속도와 종료

- **Status**: RESOLVED
- **Question**: 60초 이후의 배속과 종료 방식, 상한은 어떻게 처리할까요?
- **Options**: 기존 3배속 90초 또는 2배속과 벨트 가속·스프링 후보 비교, 서버 내부 안전 상한
- **Recommendation**: 2배속으로 낮추고 180초 안전 상한에서 네 후보를 비교해 자연 종료율과 밸런스를 함께 검증한다.
- **Answer**: 사용자가 2배속과 트랙 가속을 요청하고 제안한 네 가지 실험과 안전 상한을 현재 피처에 추가하도록 동의했다.
- **Decision**: 기존 1,191개 복수 생존 사례로 후보를 비교하고 선정한 설정을 12,000경기로 확인한다. 남은 연장 시간은 표시하지 않는다.
- **Spec Refs**: FR-5, AC-7

## SC-06: 전원 탈락과 제한된 중계 음성

- **Status**: RESOLVED
- **Question**: 전원 탈락 처리와 업적·음성 범위는 어떻게 할까요?
- **Options**: 기존 위치 판정 또는 무효와 전액 반환, 상황별 음성 수 선택
- **Recommendation**: 무효·반환과 연장 9초 우승 적중, 전원 탈락 히든 3종 및 전용 연출
- **Answer**: 사용자는 전원 탈락 시 베팅을 돌려주기로 하고 제안한 네 작업에 동의하되 TTS를 각 2개씩만 요청했다.
- **Decision**: AC-8~11에 반영한다. 문구별 지정은 없어 두 상황의 제안 목록에서 앞 두 개씩을 선택했다. 총계는 tests/achievements.test.ts와 PRD에서 확인한 112개에 3개를 더한다. T07 측정은 당시 판정 기준으로 보존한다.
- **Spec Refs**: FR-6, FR-7, FR-8, AC-8, AC-9, AC-10, AC-11

## D001: 레이서 조형과 버전 전환 (2026-12-15)

- **Context**: 기존 12종은 모두 최장축 0.75m이고 흰 사진을 잘라 쓴다. 기존 시드는 같은 행을 갱신하지 않으며 재생 검증은 ID별 콜라이더 하나만 참조한다.
- **Constraints**: 기존 경기·전적 보존, 볼록 껍질 정렬, 세대 교대 중 구 웹의 파일 경로 보호.
- **Options**: 제자리 덮어쓰기는 기존 좌표·캐시와 충돌하며 별도 일러스트는 조형 불일치가 생길 수 있다.
- **Decision**: 직접 만든 메쉬를 전용 조명으로 렌더링하고 신규 파일과 충돌 데이터를 버전화한다. 이미 편성된 출전은 유지하고 기존 DB의 전환은 새 실행기의 편성 트랜잭션과 결합한다.
- **Rationale**: 모델·아이콘·접촉면을 함께 검증할 수 있고 구 경기에서 새 크기가 섞이지 않는다.
- **Trace**:
  - **DOING 시작 시점**: 이전 행의 자산 경로와 충돌체만 바꾸는 방식으로 검증한다.
  - **DONE 전 확정 시점**: 직접 제작한 12쌍과 전환·복원 및 임의 회전 보정, 전체 실험을 확인했다.
  - **머지 후 확인**: 통합 대기
- **Evidence**:
  - **Commit**: cf773f1, aea3337, 8b9c0da, 83a95e3
  - **PR**: 로컬 작업
  - **Test/Log**: 아래 T01~T05 검증 기록과 tasks.md
- **Consequences**: 구 모델 보존으로 배포 파일 총량은 증가한다. 승률이 달라질 수 있다.

### Performance Evidence

- 6849c53과 동일함을 git diff로 확인한 기존 12종 [기준 CSV](artifacts/performance/before.csv) 및 [측정 코드](artifacts/performance/measure.py). GLB 2,758,280B, PNG 1,523,809B, 삼각형 107,158개. 아래는 제작 직후의 측정값이다.

### Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: Codex 01a2794f-3a37-7402-87fd-274ecc72b1a9 (Huygens the 2nd), plan_reviewer, model inherit, reasoning high, onUnavailable inherit
- Reviewed Spec Hash: 7befcf932edad1f514ba7c5f5fc686a8ac2cc85f8b5178f864148d68242d8071
- Reviewed Plan Hash: e7a22fd38f345b1ed2f425d2b734e629a6ff702978030225fae5f272b88a72ad
- Evidence: spec.md AC-3~4와 plan.md 31·85·96~98행 대조, 정규화 해시 확인. 원복 후 두 세대 경기 보존과 자세별 중심·접지 수치 검증이 부족했다.
- 반영: 격리 DB의 원복 후 기존·신규·원복 경기 재생과 7개 자세의 접지·중심 허용치를 추가했다. 남은 지적은 없으며 한도 1회로 본문 해시가 달라진 수정안은 독립 재검수하지 않았다.
- Blender 5.4.0 Alpha의 백그라운드 기본 설정에서 scripts/prepare-arcade-racers.py를 두 번 실행했다. [1회](artifacts/performance/run1.csv) · [2회](artifacts/performance/run2.csv) 모두 해시와 크기 동일. 충돌체도 바이트 일치. Python 3 measure.py에 public/racers/arcade-v2를 전달한 합계로 GLB 625,628B(77.318% 감소), PNG 272,395B(82.124% 감소), 삼각형 9,768(90.884% 감소). 감소율은 (이전−신규)/이전 ×100이다. 결정적 정적 속성이므로 워밍업·캐시는 무관하다. 구형 보존으로 배포 파일 합계는 898,023B 늘고 별도 충돌체 JSON은 28,690B다. 실제 FPS나 브라우저 메모리 변화는 미측정이다.
- [요약](artifacts/performance/summary.json) · [모델별 실측](artifacts/performance/physics.json). 최대 접지 오차 7.26e-8m, 중심 편차 1.50e-8m 미만. PNG 여백 최소 16px. Blender 아이콘과 Three.js 정면, 구·신 달걀과 미니카의 픽셀 보기 확인. [선택 시안](artifacts/change-report.html)과 같은 12종별 무늬와 실루엣을 확인했다.

### T02 버전 전환과 복원

- [PostgreSQL 17.12 격리 검사](artifacts/postgres17.json). 구→신→구 3경기의 저장 파일을 다시 읽어 낙하와 결과 완료를 확인했다. 파일 누락, 미등록 경로, 마지막 업데이트 예외에 부분 변경이 없었다. 전적·소유품 보존과 재시드 멱등 확인.
- RACER_ASSET_VERSION 기본값 arcade-v2, 호환 버전에서 base 지정으로 복구한다. 계획 검수 후 새 충돌체에서 기존 시드 9가 연장 예시 조건을 충족하지 않아 개발 미리보기만 28로 교체했다. 관련 추가 공용 문서 영향은 UPDATE docs:prd/race-simulation-overview.md이며 T02 Docs에 연결했다. 실제 경주 난수와 고정된 과거 물리 회귀는 보존했다.

### T03 UI와 1차 경기 검증

- [12종 비교](artifacts/models.png), [구·신 모바일 경기장](artifacts/overview.png), [충돌·낙하](artifacts/events.png). 1280×900, 390×844 로컬 앱과 PostgreSQL에서 시계와 중계 입력을 제어했다. 12종 카드·도감·추적, 정면·탑뷰·모바일 상세, 흰 배경 처리와 에셋 누락 복구를 확인했다. 기존 Edge 경고 7건은 남는다.
- 120경기 모두 순위·유한 좌표·출발·리플레이 검증 통과. 최초 신형은 60쌍 중 48쌍의 승자가 달랐다. 각 42회 출전에서 미니카 6→14, 컵라면 8→1. [임의 착지](artifacts/landings-before.json) 신형 440건 중 49건에서 최저점 오차가 5mm를 넘었다. 대표 7자세 외에서 달걀 최대 17.817mm다. 최종 측정 전 AC-3 보완이 필요하다.

### 추가 검증 결정

- 사용자가 요청한 대량 시뮬레이션은 기존 AC-4 비교에 덧붙여 최종 신형을 자세히 분석한다. 승인된 조형·제품 동작·검증 계약은 유지한다. 신규 영구 벤치마크나 밸런스 조정은 제외한다.
- T04는 AC-3 접지 보완으로 기존 제작 코드와 기존 검사만 갱신한다. 초안 모델의 육안 검증을 유지할 수 있게 GLB·PNG 해시를 보존한다. 동일한 120경기를 최종 충돌체로 다시 계산하고 임의 착지·회전 편차와 시드 의존 회귀, pnpm test:racers, pnpm test:race, lint, typecheck, build를 확인한다.
- T05는 T03 동일 런타임에서 물리 본체를 사용하는 임시 측정이다. 신형으로 200블록을 만들고 블록별 12종 무작위 순열에서 12번 순환 이동해 8개(난투 10개)를 뽑는다. 트랙 간 같은 블록과 경기 시드를 공유한다. 각 트랙 2400회에서 레이서마다 각 위치 200회를 확인한다. 출전 대비 우승·평균 순위·탈락, 1/N 대비 차이와 트랙 편차, 60Hz 틱·60초 이후 3배속을 반영한 관전 시간, 연장·상한을 관찰한다. 전체 승률은 출전 수 가중이며 통제 실험 결과임을 명시한다. 자료·보고서 보존은 주 에이전트가 담당한다.

### T04 최종 충돌체

- 전체 메쉬의 볼록 외곽에 쓰인 정점으로 교체했다. 기존 충돌체·GLB·PNG는 그대로이고 신형 충돌체 JSON은 28,690B에서 73,271B로 증가했다. T01의 [초기 기록](artifacts/performance/summary.json)은 보정 전이다. [보정 전](artifacts/physics/dense-before.json)과 [보정 후](artifacts/physics/dense-arcade-colliders.json) 각 393,216방향에서 5mm 초과 30,698→0. 7자세도 통과했다.
- [120경기](artifacts/physics/trial.json) · [최종 집계](artifacts/physics/summary.json) · [착지](artifacts/physics/landings.json). 재실행 일치, 신형 착지 443건 중 5mm 초과 0건, 최대 차이 0.001mm. 60쌍 중 53쌍의 승자가 달랐다. 42회씩 출전한 미니카 6→10, 컵라면 8→3, 벽돌 13→13승. 통제 표본 결과로 일반화할 수 없다.
- 최종 연장 예시 시드는 23으로 동기화했다. [호환 전환 재검증](artifacts/physics/postgres17.json) 및 데스크톱·모바일 개발 미리보기 확인. T03 UI 비교는 보정 전으로 모델·이미지는 변경되지 않았다.

### T05 대량 시뮬레이션

- [분석 화면](artifacts/balance/index.html) · [12,000경기 CSV](artifacts/balance/raw.csv) · [레이서별](artifacts/balance/racers.csv) · [트랙별 시간](artifacts/balance/timing.csv) · [위치별](artifacts/balance/lanes.csv) · [트랙 편차](artifacts/balance/spread.csv).
- 83a95e3의 pnpm build:race 출력과 [임시 실행 코드](artifacts/balance/simulate.cjs.txt)를 사용했다. 임시 경로로 .cjs 확장자로 복사해 프로젝트 루트에서 node 파일경로 새결과경로 6으로 재현한다. Node 22.23.2, Rapier 0.21.0, macOS arm64. arcade-v2/12x200/v1 키로 SHA-256 추출 및 거절 표집으로 200개 순열과 2,400개 서로 다른 시드를 정했다. 5개 트랙 각 12회 순환 × 200블록, 총 100,800회 출전이다. 6개 워커로 본 실험 853.4초. 계정·운영 DB·베팅 기록은 사용하지 않았다.
- [유효성·재실행](artifacts/balance/validation.json) · [별도 Python 재집계](artifacts/balance/independent.json). 순위 오류·비유한 좌표·실패 0건. 504가지 트랙·위치·레이서 조합마다 200회, 25개 재실행 결과와 gzip 해시 일치. 전체 1인당 8,400회 중 미니카 2,310승(27.50%), 벽돌 1,628승(19.38%), 테니스공 182승(2.17%). 신형 기준 미니카는 기본·급경사·초고속, 수박은 난투, 청테이프는 미끄럼에서 1위다. 청테이프 최고·최저 간 30.69%p 차이가 난다.
- 평균 관전 44.94초, 물리 47.28초, 연장 2,701회·상한 652회 중 복수 생존 651회, 생존자 0명으로 끝난 경기 6회다. 관전 시간은 출발부터 종료 틱까지 3,600틱 이후 3배속이다. 판정된 우승을 기준으로 한다. 구간은 200개 블록의 표준오차에 1.96을 곱한 근사 범위이고 트랙 간 공유 시드·편성·인원·위치 효과를 분리한 인과 추정은 아니다. 능력치와 경제는 변경하지 않았다.

### Feature Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: Codex 01a27997-72f6-7561-8eb3-cab5c3b65d87 (Galileo the 2nd), feature_reviewer, model inherit, reasoning high, onUnavailable inherit
- Base: 87cf8c7eb5ed618408f3bb884a328da6ed8092f0
- Pre-PR Reviewed Head: 83a95e355139c1505bc90fbd5f3f7c2dc14ed279
- Pre-PR Reviewed Tree: e16d2a800932a864e69f23d968cf5a5f2ede292f
- Evidence: c4d20a5 이후 변경, 문서 f32c42f와 최신 계획·공용 문서 5개, PostgreSQL 기록 검수. 393,216방향과 120경기 재실행, 12,000경기 입력·CSV 재검산 및 25건 재실행 해시 일치. 복구 검사 구형 URL 제한, 정산 검사 컵라면 순위 상수, 시안 설명과 실측 상태 불일치 지적.

### 검수 후 조치

- 복구 검사는 base와 arcade-v2 경로의 파일명이 해당 레이서 ID와 일치하는지 확인한다. 로컬 파일 응답으로 두 세대 GLB 24개 해시가 일치했고 서로 다른 ID를 넣은 두 음성 사례는 거부됐다.
- 정산 검사는 해당 경기의 저장된 컵라면 URL로 독립 기대 순위를 선택한다. 실제 STANDARD seed 1 고정 8레인 재실행에서 우유팩은 모두 1위, 컵라면은 base 5위와 arcade-v2 6위였다. 지급액 기준은 같다.
- 비교 자료에서 실제 렌더와 크기 예시를 구분했다. 검수 상한 1회로 수정 이후 독립 재검수는 없으며 전체 Docker 배포 전환 및 운영 환경은 확인하지 않았다.

### T06 Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: Codex 01a279b2-5c22-79b1-83a1-bb8a7e1d174a (Helmholtz the 2nd), plan_reviewer, model inherit, reasoning high, onUnavailable inherit
- Reviewed Spec Hash: d323d17c58cb6ced2ebff60886dac630bf46a11c5e59b56f26783b8ac9f0a255
- Reviewed Plan Hash: 163b88844017fdc47d18c57539f9dfc246950f6e329e95ae7ea24d182b4696e6
- Evidence: 정규화 해시와 spec.md 67행, plan.md 131~135행 대조. 고정 후보와 실제 입력 대조, 트랙 특성 및 순위 기댓값 독립성 보강 요청.
- 조치: 실행 및 판정 4·6·7에 독립 순위 계산과 혼합 설정 거부, 실제 편성 25건과 고정 실험 대조 및 특성별 측정을 추가했다. 1회 한도에 따라 수정본은 독립 재검수하지 않았다.

## D002: 신형 물리 설정과 트랙 균형 (2026-12-15)

- **Context**: 미니카의 기본 승률 41%와 테니스공의 전체 승률 2.17% 등 편차를 완화한다.
- **Constraints**: 기존 경기와 고정 지급표를 유지하고 관전 중 경사는 고정한다.
- **Trace**: 질량·마찰·탄성 후보와 트랙 설정을 동일 입력에서 비교하고 편성에 고정한 값을 계산과 발행까지 유지하는 방향으로 시작한다.
- **Decision**: 저장된 트랙 설정과 실제 출전 물리값을 계산의 기준으로 삼고 승인된 프리셋만 허용한다.
- **Rationale**: 새 실행기가 이미 편성된 경기에 새 설정을 적용하는 오류와 발행 실패를 막는다.
- **Options**: 동일 탐색 시드에서 A~M을 비교했다. A는 능력치만 바꿨고 나머지는 트랙 변수도 탐색했다. 18블록에서 J와 L만 모두 충족했고, L의 트랙별 최대 평균 지급액(15.868P)과 관전 시간 변화가 J(16.285P)보다 작았다.
- **검증 결과**: L을 고정해 기존 12,000경기와 동일한 시드·배치, 분리된 3,000경기 순으로 확인했다. 12종 전체 승률 8.46~15.17%, 평균 7.71~10.29P, 독립 검증 8.14~14.48%, 7.68~10.41P. 두 집합 모두 12종 각각 균등 승률 이상 트랙이 있다. 스마트폰은 별도 시드에서 171/2,100으로 경계에 가까워 재표본에서 달라질 수 있다.
- **Evidence**: [비교 및 원자료](artifacts/balance-tuned/index.html), [고정값](artifacts/balance-tuned/frozen.json), [탐색](artifacts/balance-tuned/selection.log), [집계](artifacts/balance-tuned/audit.json), [실제 워커와 화면 확인](artifacts/balance-tuned/final-checks.log), [화면 측정](artifacts/balance-tuned/ui.json), [정산](artifacts/balance-tuned/settlement.json). 이전·신규 각 25건 재실행과 실편성 5+25건을 대조했다.
- **재현**: Node 22.23.2, arm64, Rapier 0.21.0. 별도 빈 작업 폴더에 9f2aaea와 조정본의 pnpm build:race 출력 out/race를 old와 fixed로 복사하고 의존성을 연결한다. [실행기](artifacts/balance-tuned/run.cjs.txt), [본검증](artifacts/balance-tuned/final.sh.txt), [평가](artifacts/balance-tuned/score.py.txt)에서 .txt를 떼고 trials의 A~M.json을 같은 루트에 둔다. node run.cjs 이름 블록수 워커수 순으로 A~M을 순차 실행(A~C 8, D 10, E~M 18블록, C만 9워커 나머지 8). I의 변하지 않은 4개 트랙을 K,L,M이 재사용한다. python3 score.py와 bash final.sh를 실행한다. [독립 검산](artifacts/balance-tuned/check.py) 인자는 기존 raw.csv, tuned/raw.csv, independent/raw.csv 순이다.
- **상충 및 한계**: 기본 승률 표준편차 10.30→5.51%p. 급경사 안정 상위군 생존 32.57초(기본 30.31), 초고속 구름 상위군 승률 16.67%(기본 9.36), 난투 충돌 표본 평균 31.83(기본 14.56), 미끄럼 기존 약세군 승률 15.66%(기본 8.08). 미끄럼 청테이프 승률은 34.56%로 높다. 평균 관전 44.94→48.29초, 연장 22.51→32.19%, 상한 5.43→9.94%. 물리·경제 규칙을 보존했으며 여러 변수의 인과 기여도는 분리하지 않았다. 실제 운영 배포와 전체 Docker 전환은 제외했다.

### T07 Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: Codex 01a279fb-e4d4-75c3-b1ed-1613b2e28b5a (Halley the 2nd), plan_reviewer, model inherit, reasoning high, onUnavailable inherit
- Reviewed Spec Hash: ecbb75dfb4133c63a0c3f8abb3c7bfa56ca9ab61c8549bc5abdd3c9e82a55b8c
- Reviewed Plan Hash: c5255581f46b8fd5ef6c01664d9e6e39dca00aac8c2ab37ce16e59eedfc0b198
- Evidence: FR-5, AC-7 및 plan.md 145·152~154행 대조와 정규화 해시 확인. 연장 경기 정규 구간과 강제 판정의 독립 기댓값이 부족했다.
- 조치: 실행과 판정 6·7에서 연장 진입 경기 전체의 정규 매 틱 대조, 즉시 종료 및 동시 탈락과 거리·시드 동점 판정의 독립 기준을 추가했다. 검수 한도 1회로 수정본은 독립 재검수하지 않았다.

## D003: 연장 종료와 경기별 시간 규칙 (2026-12-15)

- **Context**: T06의 1,191건에서 복수 생존 상한 판정을 기록했다.
- **Constraints**: 정규 60초의 물리, 구형 3배속 경기와 정산, 5,400틱 도달 업적 조건을 유지한다.
- **Decision**: 신규 편성에만 2배속과 내부 안전 상한을 연결하고 저장된 세대와 파일의 배속을 대조한다.
- **Rationale**: 구 경기의 탈락 시각과 서버 종료 시각이 바뀌지 않아야 한다.
- **Trace**: 같은 연장전에서 가속과 반동을 구분해 시험하고 정규 구간 보존과 자연 종료율을 대조한다.
- **Options**: [후보 4개](artifacts/overtime/trials.json)에서 같은 1,191건을 물리 180초까지 관찰했다. 상한 연장 A는 59건, 가속 강화 B는 38건, 반동 약화 C와 센서 하강 D는 0건의 강제 판정을 기록했다.
- **선정 결과**: [C 설정](artifacts/overtime/choice.json)은 D보다 전원 탈락(1 대 5), 우승 변경(643 대 675), 최장 관전(69.80 대 71.39초)이 적었다. 신규 v3는 연장 가속을 0.4m/s²로 높이고 스프링 반동을 1,200틱에 걸쳐 0으로 줄인다. 신규 DB 제한은 0019로 넓히고 저장된 구 규칙을 보존한다.
- **Evidence**: [대시보드](artifacts/overtime/index.html)와 [본검증](artifacts/overtime/paired.json)·[별도 검증](artifacts/overtime/holdout.json). 정규 종료 8,137+2,003건 및 연장 3,863+997건의 정규 구간 해시·재실행 대조 통과. 신규 강제 판정 0건, 전원 탈락 6+3건. 두 집합 모두 12종 AC-6 충족. 최대 4,791틱으로 뉴턴도 놀랐다의 우승 적중 기회는 표본에 없었다. 조건은 유지하며 경계 입력으로 검증했다.
- **호환 근거**: [PostgreSQL 17](artifacts/overtime/postgres17.json), [무버전](artifacts/overtime/legacy17.json), [화면](artifacts/overtime/ui.json), [이벤트](artifacts/overtime/events.json), [데스크톱](artifacts/overtime/arena-2x-65.png)과 [모바일](artifacts/overtime/mobile65.png). 격리 DB에서 기존 베팅 보존, 마감 실패 2회 뒤 전액 환급 8건 확인. 실제 워커 출력을 사용하되 브라우저의 시각·이벤트는 통제했다. 상한 10,800틱의 DB 결과는 합성 입력이다. 운영 배포는 제외했다.
- **재현**: [실험 스크립트](artifacts/overtime/reproduce/)의 .txt를 제거하고 별도 빈 경로에 이전 balance-tuned의 두 입력 CSV를 둔다. 7fb37e2와 변경 버전에서 pnpm build:race 후 out/race를 각각 old와 final로 복사하고 node_modules를 연결한다. 작업 경로 O를 그 임시 폴더로 내보낸다. python3 setup.py, bash trials.sh, python3 audit.py, python3 compare.py, python3 instrument.py old, bash baseline.sh, bash final.sh 순으로 실행한다. [검산](artifacts/overtime/check.py)은 기존·신규 paired.csv, 기존·신규 holdout.csv 순이다. [원자료 지문](artifacts/overtime/sha256.txt) 참조.

### Performance Evidence

- [준비 시간 원자료](artifacts/overtime/timing.csv) 및 [집계](artifacts/overtime/timing.json). Apple M4, Node 22.23.2 단일 워커, 트랙별 정규와 장기 각 1건을 3회씩 구·신 순서 교대, 예열 각 1회 제외. node timing.cjs와 python3 timing.py로 측정했다. 워커 시작부터 인코딩, 검증, 로컬 파일 저장 및 루프백 재조회까지 각 30회 평균 720.76→696.77ms, 표준편차 107.78→94.57ms, 최대 1,039.89→985.14ms. 평균 차이 −23.99ms. DB 및 운영 환경 지연을 제외한 로컬 관찰치다.

### T08~11 Plan Review Round 1/1

- Status: Done
- Decision: changes_requested
- Reviewer: Codex 01a27a29-cbfc-7492-8735-b2919f71eecd (Kierkegaard the 2nd), plan_reviewer, model inherit, reasoning high, onUnavailable inherit
- Reviewed Spec Hash: 31b09735525e3f1763e2d0759bf9ac3d9b32c61d7596c53ab1ec80ab32784d1a
- Reviewed Plan Hash: f0a84132560d3c1ade9dba7f9380c4c3866f514bb908b97bb56c37ca490b7055
- Evidence: plan.md 54~73, 176~178과 FR-6·7 대조 및 정규화 해시 일치. 부분 환급, 결과 선공개, 미송출 처리와 개인 정보 노출 검증, 공용 문서 영향 보강을 요청했다.
- 조치: 실행 계약 7·8과 문서 영향 근거를 보완했다. 검수 한도 1회로 수정본은 독립 재검수하지 않았다.

## D004: 무효 경기와 반환에 따른 활동 구분 (2026-12-15)

- **Context**: 기존 우승자 필수 처리와 취소 환불만으로는 전원 탈락의 관전과 반환을 구분할 수 없다.
- **Constraints**: 기존 공식 기록과 미결제 베팅 호환, 동일 활동과 환급 중복 방지, 서버에서 비공개 히든 조건 판정.
- **Decision**: 편성에 결과 규칙을 보존하고 정산 영수증·공식 결과와 관전 활동으로 보상을 구분한다.
- **Rationale**: 단순 잔액이나 취소 상태로 ALL-IN을 추정하면 일반 차감과 준비 실패에도 보상이 잘못 발생한다.
- **Trace**: FR-6~8, AC-8~11, T08~11. races.result_rule과 result_reason에서 정산, 활동, 결과 중계로 이어진다.
- **Evidence**: [15,000경기 재집계](artifacts/allout/records.csv)와 [3종 동시 지급](artifacts/allout/1280-earned.png). 실경기 입력 9건에서 공식 승자 없이 무효 처리하고 PG17에서 15P 원금·원장 1건과 일반 베팅으로 잔액이 0P가 된 경우의 ALL-IN 제외를 확인했다.

- **T08 Evidence**: 정산 활동 v5의 배속을 보존하며 4,680/5,220틱부터 인정한다. v1~4는 기존 5,400틱을 유지한다. lint, typecheck, wallet·betting·격리 PG 업적과 베팅 총 97개 통과, 임시 21,619개 시간·중복 입력 대조 통과. 다음 단계에서는 신규 무효의 예약 해제·반환과 전적 제외를 확인한다.

- **T09 Evidence**: 신규 0명 종료는 ALL_OUT으로 공식 순위·우승 없이 처리한다. 실제 6+3건을 워커로 재생해 해시 일치, 구 편성 유지. 격리 PostgreSQL 17 마이그레이션·롤백·동시 정산·재시작, 5+10P 합산 반환 1회와 스트릭·전적 보존 확인. 509개, lint·typecheck·build:init·build 통과. 상한 2명은 합성 검증했다. 접수된 미송출 확성기는 기존 과금 유지, 광고 대기 순번 유지. 다음은 연출과 음성이다.

- **T10 Evidence**: ElevenLabs Eleven v4 스포츠 / e스포츠 캐스터 한국어로 4문구를 각 1회 요청, 자동 시안 중 첫 버전만 사용. MP3 mono 44.1kHz 128kbps 1.99·1.90·2.78·2.76초, 로컬 합성 효과 2종. [전원 탈락](artifacts/allout/1280-owner-1-mute-out.png) 2.4초 후 [처리 중](artifacts/allout/1280-owner-1-mute-refund.png) → [확정](artifacts/allout/390-owner-1-mute-paid.png), [게스트](artifacts/allout/390-guest-1-mute-refund.png). lint·typecheck·race 361개 통과. PG 9건과 시계 제어 Chromium 1280/390 86개 관찰로 조합 4종, 무음·재접속·홈·당사자 반환음 1회 확인. 실기기 지연 미측정. 다음은 히든 보상이다.

### 신규 편성 기준 재집계

[동일 입력](artifacts/overtime/paired.csv)과 [별도 시드](artifacts/overtime/holdout.csv)의 최종 생존 수가 0인 경기만 출전·승수 분모 및 분자에서 모두 제외했다. [트랙·레이서별 전후 집계](artifacts/allout/records.csv)는 승수 ÷ 해당 레이서 출전 수 × 100으로 계산했다. 기존 경기의 저장 순위와 과거 실험은 수정하지 않았다.

| 표본 | 전체 | 전원 탈락 | 유효 | 69초 이상 유효 | 출전별 10P 가정 시 반환 |
|---|---:|---:|---:|---:|---:|
| 동일 입력 | 12,000 | 6 | 11,994 | 94 | 540P |
| 별도 시드 | 3,000 | 3 | 2,997 | 23 | 260P |

무효는 9/15,000(0.06%)으로 HIGH_SPEED 4건, BRAWL 4건, STEEP_INCLINE 1건이었다. 117건은 ‘뉴턴도 놀랐다’ 시간 조건에 해당하며 실제 달성은 해당 경기 1위 적중자만 가능하다. 금액은 비교용 가정이며 실제 서비스의 지급 내역이 아니다.

- **T11 Evidence**: [히든 13/전체 115](artifacts/allout/1280-earned.png), [미달성 잠금](artifacts/allout/390-locked.png), [천사 유령](artifacts/allout/390-ghost.png)과 두 칭호 확인. PG17 92개, 외부 노출 검사 포함 API 12개, Chromium 데스크톱·모바일 에뮬레이션, 활동 순서·중복·롤백·관리자 해제·보상 알림 3건·공개 JS 36개 비공개 확인. wallet 41·auth 7·racers 33·betting 4·race 361·presentation 3, lint·typecheck·build:init·build 통과. 기존 Edge Runtime 경고 7개 유지. 다음은 로컬 통합 검증이다.
