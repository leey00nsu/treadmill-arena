# Tasks: prop-catalog

## 태스크 규칙

- **상태**: 기본은 `[TODO]` → `[DOING]` → `[DONE]`; `workflow.agentReview.task.enabled=true`이면 `[DOING]` → `[REVIEW]` → `[DONE]`
- **구현 위임**: `workflow.agentExecution.task.enabled=true`이면 설정된 worker가 반환된 `workerContract`를 따르고 `workflow-stage` 재호출이나 재위임 없이 직접 실행하며, 프로젝트 코드와 태스크 범위 검사만 담당합니다. 메인 에이전트가 이 문서, 태스크 상태, 커밋, 승인, 원격 작업을 유지합니다.
- **태스크 공유 / 확인**:
  - `[TODO] → [DOING]`: 시작 전 태스크 제목을 공유하고 `tasks.md`에서 상태를 함께 갱신합니다
  - `[DOING] → [REVIEW]/[DONE]`: 완료 전 결과/검증을 공유하고 같은 수정에서 `Acceptance`와 `Checklist`를 함께 갱신합니다
  - `[REVIEW] → [DONE]`: 완료 전에 반환된 리뷰 Round와 fresh 태스크 리뷰 Evidence, Decision, Reviewed Head, Reviewed Tree를 기록합니다
  - 태스크 상태 변경 전에 승인이 필요한 경우는 문서화된 review checkpoint 또는 원격/파괴적 작업 직전뿐입니다.
  - 워크플로우가 요구하지 않는 standalone `OK` 승인 단계는 만들지 않습니다.
  - 해당 태스크의 `Checklist`에 unchecked 항목이 남아 있으면 `[DONE]`으로 전환하지 않습니다.
  - `workflow.agentReview.maxRounds`는 fresh 리뷰의 최대 실행 횟수입니다. 마지막 허용 Round가 `changes_requested`이면 지적을 한 번 반영하고 남은 finding과 그 결과의 target 변경을 잔여 위험으로 보존한 뒤, 추가 리뷰나 사용자 승인 없이 리뷰 게이트를 자동 완료합니다. `maxRounds=1`이면 Round 2는 없습니다. `blocked`는 자동 완료하지 않습니다.
- **PRD 매핑(권장)**: 각 태스크 라인에 `[PRD-FR-001]` 또는 `[PRD-SCOPE-V1-DESKTOP-EDITOR]` 같은 기존 PRD 요구사항 ID 태그를 추가하거나, PRD와 무관한 태스크는 `[NON-PRD]`로 표시하세요.
  - 단, `tasks.md`에서 PRD ID를 임의로 만들지 마세요. `docs/prd` 또는 상위 요구사항 문서에 먼저 정의된 ID만 참조해야 합니다.
  - 레거시 문서에 아직 PRD ID가 없다면, 먼저 원문 요구사항 문서에 ID를 backfill한 뒤 `spec.md`의 `PRD Refs`와 태스크 태그를 함께 맞추세요.
  - `[NON-PRD]`는 내부 구현 작업 전용입니다. 사용자 동작, acceptance criteria, 범위가 바뀌는 태스크라면 PRD를 먼저 backfill하고 `[PRD-...]`로 태깅하세요.
- **디자인 시스템 동기화(조건부)**: `docs/designs/design-system.md`를 변경하는 태스크는 영향 받는 디자인 문서, token/theme, 공통 UI, Storybook/workbench와 검증을 같은 task의 `Checklist`에서 추적하세요. 영향이 없는 영역은 변경하지 말고 영향 여부만 확인합니다.

---

## 로컬 추적 정보
- **문서 상태**: Approved
- **레포**: treadmill-arena
- **브랜치**: `feat/261211113243F6DUMR-prop-catalog`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261211113243F6DUMR-prop-catalog/artifacts/review-trace.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 서버 조회의 콜라이더 부피 검증
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 0c13a13d9d3ea27a12b9d3a99929674673a22ef1
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 392d8aba5044c98365d792929cff0ad38db1cec1
  - Feature 리뷰가 확인한 project code tree SHA

---

## 태스크 엔트리 포맷

```markdown
- [TODO][PRD-FR-001] T-{feature-ref}-01 {태스크 제목}
  - Date: YYYY-MM-DD
  - Acceptance:
    - (검증 조건)
  - Checklist:
    - [ ] (서브 태스크)
  - Docs:
    - (`docs:<path>` 또는 `project:<path>` 대상을 사용하거나 이 섹션을 생략)
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -
```

> 위 예시의 `PRD-FR-001`은 가능한 `PRD-*` key 중 하나일 뿐입니다. 아직 PRD 원문에 정의되지 않았다면 태스크에 먼저 넣지 마세요.
> 처음엔 탐색/내부 작업이었더라도 제품 요구사항 변경으로 이어졌다면, `NON-PRD`로 두지 말고 PRD를 먼저 갱신한 뒤 `[PRD-...]`로 재태깅하세요.

---

## 태스크 목록

> 아래에 태스크를 추가하세요. **최소 1개가 필요**합니다.
> 태스크는 하나의 순차 리스트로 유지하고, 위에서 아래 순서 자체를 실행 우선순위로 취급하세요.
> 새 태스크 append에는 `npx lee-spec-kit task add <feature-ref> --title "..." --ref NON-PRD --acceptance "..." --check "..." --doc "docs:prd/system-architecture.md"` 사용을 우선하세요.
> 새 태스크는 마지막 기존 태스크 아래에 완전한 태스크 블록으로 추가하세요. `PRD-FR-001`이나 `PRD-SCOPE-V1-DESKTOP-EDITOR`처럼 이미 정의된 PRD key를 사용하거나, 내부 작업이면 `[NON-PRD]`를 사용합니다.
> placeholder 상태의 `Acceptance` / `Checklist`를 그대로 두지 마세요. 구체 항목이 아니면 구현을 시작하지 않습니다.
> 수동 편집이 필요하면 현재 태스크 근처가 아니라 `태스크 목록`의 마지막 기존 태스크 block 아래에만 append 하세요.

---

- [DONE][PRD-PROP-CATALOG] T-261211113243F6DUMR-prop-catalog-01 기본 프롭 배포 모델·썸네일과 콜라이더 준비
  - Date: 2026-12-11
  - Acceptance:
    - AC-1·AC-2. 승인 명단 12종의 GLB·썸네일을 로드하고 원본 대비 크기 감소와 실루엣·주요 색상 보존을 확인한다.
    - 각 hull의 로컬 좌표가 GLB와 맞고 Rapier에서 12개 콜라이더를 구성할 수 있다.
    - 확인 결과 · 원본 24개 해시가 일치했다. 배포 GLB·PNG 24개가 실제 정적 URL에서 제공됐고 GLTFLoader·PNG 디코더에서 모두 열렸다. 별도 재생성 25개 파일이 기존 산출물과 동일했다.
    - 확인 결과 · GLB 합계 88.78%, PNG 합계 81.60% 감소했다. 동일 두 시점의 12종 외형·색상을 비교했고 일부 세부 질감이 부드러워진 것을 기록했다. [측정과 비교](./artifacts/change-report.html#asset-results)
    - 확인 결과 · 모든 모델의 최대 길이 0.75m, 변환 적용 GLB와 hull 3축 경계 오차 최대 0.000000487m를 확인했다. 비대칭 방향이 유지되고 Rapier 0.21.0에서 콜라이더 12개를 생성했다.
  - Checklist:
    - [x] 원본 폴더를 인자로 받는 배포 에셋 제작 절차를 추가하고 GLB·PNG 12쌍과 hull을 생성한다.
    - [x] 원본 SHA-256 재대조, 파일별 전후 크기·삼각형·해상도, 배포 URL 디코딩과 시각 근거를 남긴다.
    - [x] 모델의 노드 변환·미터 스케일·비대칭축을 확인하고 12개 hull 경계 비교 및 Rapier 생성 결과를 기록한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-DATA-SCHEMA] T-261211113243F6DUMR-prop-catalog-02 프롭 스키마와 재실행 가능한 초기 등록
  - Date: 2026-12-11
  - Acceptance:
    - AC-2·AC-3. 격리 DB에서 12종을 등록한 뒤 재실행해 ID·이름·조정값·전적이 유지된다.
    - 이름 충돌 때문에 실패한 시드는 신규 행을 남기지 않으며 충돌을 해소한 뒤 정상 적용된다.
    - 확인 결과 · 격리 PostgreSQL 17.12에서 마이그레이션 이력 3건과 기존 인증 fixture 4개를 보존했고, 12개 ID·정규화 이름·스탯·태그·에셋·콜라이더가 명단에 일치했다. 네 아키타입에 3종씩, 초기 질량비 4.0이었다.
    - 확인 결과 · 벽돌의 mass 1.37, friction 0.92, restitution 0.62, 점수 14/88, 태그·10경기·3승·우선 출전 설정을 적용한 뒤 재실행해 12개 행이 일치했다. 이름·ID 충돌은 각각 신규 행 0개였고 재시도에서 12개를 등록했다.
    - 확인 결과 · 삽입 중 실패는 sequence의 (1, false) → (2, true)와 오류 P0001로 확인했다. 신규 행은 0개, 기존 벽돌은 동일했고 오류 제거 후 11개 추가·1개 유지였다. 동시 실행과 에셋 누락 오류도 확인했다. [운영·재생성 안내](../../prd/prop-catalog-overview.md)
  - Checklist:
    - [x] props 스키마·SQL·메타데이터, 아키타입·스탯·태그 명단과 토대 데이터 검사를 작성한다.
    - [x] 파일 존재를 확인하는 pnpm db:seed:props를 연결한다. 격리 PostgreSQL에서 최초 적용, 조정값과 전적 보존, 이름·ID 충돌, 최초 행 삽입 이후 오류와 전체 롤백, 복구를 각각 검증한다.
    - [x] 카탈로그 개요를 작성하고 운영 등록 및 재생성 절차를 정리한다.
  - Docs:
    - docs:prd/prop-catalog-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-PROP-CATALOG] T-261211113243F6DUMR-prop-catalog-03 카탈로그 조회와 전적 계약 검증
  - Date: 2026-12-11
  - Acceptance:
    - AC-4. 서버 조회에서 기본 프롭 12종의 공용 데이터와 미출전 상태를 확인한다.
    - 완료 경기 fixture를 최신순 최대 5개로 변환하고, 에셋·물리·전적 자동 검사와 전체 완료 검사에 통과한다.
    - 확인 결과 · 격리 PostgreSQL 조회에서 12종의 모델·썸네일 URL, hull, 스탯·태그와 미출전 상태 0/0/null/[]를 확인했다. 제작자 프롭과 FAILED 기본 프롭은 조회에서 제외됐다.
    - 확인 결과 · 콜라 캔의 DB 조정 스탯·태그·우선 출전·URL·10경기·3승이 시드 재실행 뒤 유지됐다. 카탈로그의 기본 24개 URL과 조정 2개 URL의 Next HTTP 응답을 모두 디코딩했다.
    - 확인 결과 · 동률 종료 시각과 미완료 경기 fixture의 최근 결과 r07·r05·r04·r02·r03, 통산 10경기·3승, 승률 0.3을 검사했다. 프롭 테스트 16개와 기존 검사 전부 통과했다.
  - Checklist:
    - [x] 서버 카탈로그 읽기 진입점과 전적 변환 경계를 연결한다.
    - [x] 에셋·물리·전적 회귀 검사를 pnpm test:props로 등록하고 Feature 검사에 연결한다.
    - [x] 격리 DB에서 미출전 전체 응답과 12종 URL의 모델·이미지 디코딩을 확인하고, 이력 fixture의 최근 5개와 통산 값을 비교한다. 공용 개요의 읽기·전적 계약을 마무리한다.
  - Docs:
    - docs:prd/prop-catalog-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

## Knowledge Publication

- **Policy**: `.lee-spec-kit.json`의 `experimental.openwiki`에서 파생
- **Lifecycle**: local은 통합 검증 후 cleanup 전에 `knowledge publish`를 실행합니다. GitHub는 `knowledge ci`로 별도 준비한 기준 브랜치 push CI를 사용합니다. local completion strategy가 `none`이면 자동 발행하지 않습니다.
- **Receipt**: 반환된 게시 artifact 안에 저장합니다. 생성 Wiki와 receipt를 Feature 커밋·리뷰에 넣지 않습니다.

---

## 완료 조건

> ⚠️ 아래 항목은 **최종 확인 체크리스트**입니다. 실제로 확인/실행한 뒤에만 체크하세요.

- [x] 모든 태스크가 `[DONE]`이며, 각 태스크의 `Acceptance` 검증 및 `Checklist` 체크 완료 <!-- lee-spec-kit:completion:all-tasks -->
- [x] 테스트 실행 및 통과 (아래에 명령어/결과 기록) <!-- lee-spec-kit:completion:tests -->
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

- 2026-12-12 · 사용자가 구현 승인 단계에서 `A`로 응답했다. 승인 범위는 기본 프롭 카탈로그 구현과 공유된 로컬 검증 결과다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어 | 마지막 실행(로컬, YYYY-MM-DD) | 결과 |
| --- | --- | --- |
| `Blender 에셋 재생성·비교` | 2026-12-11 | PASS · 24개 원본 해시, 25개 산출물 해시, 시각 비교 12종 |
| `정적 HTTP·GLB·PNG 디코딩` | 2026-12-11 | PASS · 24개 HTTP 200·디코딩 및 Next 정적 경로 24개 바이트 일치 |
| `Rapier convexHull·좌표 검사` | 2026-12-11 | PASS · 12개 생성, 0.75m 및 축 정렬 |
| `pnpm db:generate + pnpm db:migrate` | 2026-12-11 | PASS · 0002 생성, 재생성 차이 없음, 인증 fixture와 전체 이력 3건 확인 |
| `pnpm db:seed:props · PostgreSQL 17.12 스모크` | 2026-12-11 | PASS · 12종, 동일 데이터 재실행, 운영 조정·전적 보존, 이름·ID 충돌, 둘째 삽입 오류·롤백·복구, 동시 실행, 누락 에셋 |
| `pnpm lint` | 2026-12-12 | PASS · 전체 |
| `pnpm typecheck` | 2026-12-12 | PASS · 전체 |
| `pnpm test:auth` | 2026-12-12 | PASS · 2개 |
| `pnpm build` | 2026-12-12 | PASS · DB 연결 없이 |
| `pnpm test:props` | 2026-12-12 | PASS · 17개, 배포 경로·해상도·모델·hull·전적, 조회에서의 평면 콜라이더 회귀 |
| `격리 PostgreSQL 조회·Next 정적 HTTP 스모크` | 2026-12-11 | PASS · 12종 필드와 0/0/null/[], 시드 후 DB 조정값 보존, 기본·조정 URL 26개 HTTP 200·디코딩 |
| `격리 PostgreSQL 콜라이더 조회 검증` | 2026-12-12 | PASS · 첫 시드 12종, 저장된 평면 콜라이더 조회 거부, 정상 값 복원 뒤 12종 조회 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:91997c1db809fe8a192da5bc18f24b14cabffdc1d0d7c0ee6f64b79c48264736 -->
