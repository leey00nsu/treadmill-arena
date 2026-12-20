# Features 가이드

기능별 스펙, 계획, 태스크를 관리하는 폴더입니다.

## Treadmill Arena Feature 로드맵

### 게스트 플레이와 포인트 랭킹

1. **게스트 플레이와 Google 회원 전환**을 먼저 적용한다. 첫 경기장 입장 시 출석 10P로 시작하고 기존 네 부문은 공개를 허용한 회원만 집계한다. 새 회원은 같은 계정의 활동을 원래 날짜로 인정받는다. 기존 회원으로 전환할 때는 기록을 합산하지 않는다.
2. **포인트 랭킹**은 회원이 별도로 공개를 선택하도록 후속 작업에서 설계한다. 주간·월간은 정산 지급액에서 원금을 뺀 베팅 수익으로 비교한다. 출석·구제·소비·무효·환불은 제외한다. 전체는 보유 잔액과 미정산 베팅 원금의 합계를 기준으로 제안한다. 현재 잔액은 공개하지 않는다.

### 이전 로드맵

아래 순서는 [PRD v1.1](../prd/treadmill-arena-prd.md) 기준 2026-12-13의 계획이다. 레이서 스폰서십은 보류한다.

### 통합 완료

| 영역 | 기능 |
| --- | --- |
| 기반과 모델 | [앱·DB 기반](./261211113215MCB8XU-app-foundation/spec.md) · [Google 인증과 권한](./261211113243AVYGEG-google-auth/spec.md) · [기본 레이서 카탈로그](./261211113243F6DUMR-prop-catalog/spec.md) |
| 시뮬레이션과 관전 | [Rapier 물리와 리플레이](./261211113244QBCZNS-race-simulation/spec.md) · [자동 경주와 SSE](./261211113245AVRQR6-race-lifecycle/spec.md) · [픽셀 디자인 시스템](./261212051146GKY6E5-pixel-design-system/spec.md) · [경기장 3D 관전](./261211113244T9L4XE-arena-playback/spec.md) |
| 경제와 참여 | [포인트 원장과 보상](./261211113244BNPUA4-point-wallet/spec.md) · [베팅·고정 배수 정산](./261211113242ZU8WWJ-betting-settlement/spec.md) · [라이브 지표와 원클릭 응원](./261211113244QLUEZB-live-engagement/spec.md) · [실시간 랜딩](./261211113242FYEM5P-live-landing/spec.md) |

### 개발 예정

번호는 권장 순서다. 선행 조건을 충족하면 독립적으로 진행할 수 있다. 링크는 기존 초안으로 연결하며 새 기능은 아래에 범위와 완료 기준을 먼저 기록한다. 개별 스펙 작성 시 해당 항목을 정식 문서로 옮기고 링크를 연결한다. 가격·기간·한도는 PRD §3.4의 제안값을 기준으로 스펙 단계에서 확정한다.

| 순서 | 기능과 화면 | 직접 선행 조건 | 완료 기준 |
| ---: | --- | --- | --- |
| 1 | [레이서 도감](./261211113243JYSXL6-prop-gallery/spec.md) `/racers` | 기본 레이서, 자동 경주, 픽셀 UI | 비로그인 3D 상세와 정렬, 공식 최근 5경기·통산 전적 일치 |
| 2 | [프로필·닉네임](./261211113243JM8QGQ-player-profile/spec.md) `/me` | Google 인증, 지갑·베팅 정산 | 공개 별칭과 개인 전적 분리, Google 신원 비공개 |
| 3 | 아바타·칭호 상점과 보관함 `/shop` | 2, 포인트 원장 | 독립 구매·장착·해제, 중복 청구 방지 |
| 4 | 실시간 관중석 | 3, 3D 경기장, 홈·라이브 지표 | 활성 연결 수와 관중 수 일치, 칭호와 응원 반응 확인 |
| 5 | 업적과 수집 보상 | 3, 베팅 정산·일반 응원·출석 | 서버 기록으로 진행도 계산, 전용 아이템 한 번 지급 |
| 6 | 레이서 스폰서십 | 1·2·5, 3D 경기장, 원장 | 계약·인수·만료·우승 정산, 경기 결과 불변 |
| 7 | 황금 확성기 | 4·5, 일반 응원, 원장 | 유효한 응원만 한 번 차감, 좌석·팝업·음향 연동 |
| 8 | 시간제 전광판 | 3·5, 3D 경기장, 원장 | 빈 구간 즉시 노출, 대기 순서와 경기 간 잔여 시간 유지 |
| 9 | 유저 리더보드 `/rankings` | 2·3·5, 베팅 정산 | 공개 외형과 순위 일치, 사적 내역 비공개 |
| 10 | [상시 실행 배포와 복구](./261211113242WVQBLW-always-on-runtime/spec.md) | 자동 경주·정산·SSE, 4~8 통합 검증 | 재시작 후 좌석·계약·광고 복구, 중복 지급 없음 |
| 11 | [관리자 대시보드와 밸런스](./261211113243ZAWH8H-admin-operations/spec.md) `/admin` | 관리자 권한, 3~10 | 운영 조치 권한 검사, 감사 기록과 원장 보존 |

### 신규 기능별 스펙 초안

#### 상점과 보관함 · `PRD-COLLECTION` · `PRD-UI-SHOP`

- 상점에서 아바타와 칭호를 각각 미리 보고 구매한다. 보관함에서 서로 다른 세트의 아이템을 조합한다. 획득 경로와 판매 기한을 표시하고 업적 전용 보상은 판매하지 않는다.
- 동시 구매·잔액 부족·한정 판매 종료·미보유 장착을 검사한다. 칭호를 해제해도 아바타는 남고 재접속 후에도 장착 상태가 유지돼야 한다.

#### 실시간 관중석 · `PRD-LIVE-AUDIENCE`

- 고정 관중 그림을 실시간 좌석으로 교체한다. 게스트 기본 외형, 로그인 관중의 아바타 위 칭호, 내 좌석 강조, 일반 응원 점프를 제공한다.
- 빈 경기장·다중 탭·숨김·퇴장·재연결·다수 동시 입장 시 좌석 수와 SSE 인원을 비교한다. 계정 ID 없이 응원한 자리만 반응하고 모바일에서도 레이서를 가리지 않아야 한다.

#### 업적 · `PRD-ACHIEVEMENTS`

- 예측·반전·레이서별·응원·후원·출석 및 수집 활동을 다룬다. 최초 출시에는 검증 가능한 기록부터 연결한다. 후원·황금 응원·광고 출시 시 각 활동의 조건과 보상을 함께 연다.
- 취소·중복 이벤트·동시 달성·재접속에서 진행도와 지급 횟수를 확인한다. 공동 최저 베팅액, 기존 기록 소급, 콤보 기여 기준은 구현 전에 확정한다.

#### 레이서 스폰서십 · `PRD-SPONSORSHIP`

- 도감에서 고정가 첫 계약과 더 높은 금액의 인수를 제공한다. 경기장에 스폰서 이름표·왕관·오라를 표시하고 개인 화면에서 만료 시각·환급·로열티를 확인한다.
- 동시 인수와 만료·출발·우승 경계에서 계약자가 하나인지, 보상 귀속이 고정되는지 검증한다. 기존 베팅과 경주 재생 결과는 같아야 한다.

#### 황금 확성기 · `PRD-GOLDEN-CHEER`

- 일반 무료 응원을 유지하고 별도의 포인트 응원에 금색 테두리, 관중 조명, 폭죽과 특수 효과음을 연결한다.
- 대상 탈락·쿨타임·잔액 부족·중복 전송 시 부당 차감이 없어야 한다. 동시 팝업, 음소거, 동작 줄이기, 홈 미노출을 확인한다.

#### 실시간 전광판 · `PRD-LIVE-MARQUEE`

- 상점에서 공개 닉네임·선택 칭호·지정 응원 문구를 미리 보고 구매한다. 경기장 정면 간판이 비면 즉시, 사용 중이면 접수 순으로 노출한다.
- 한 경기 안의 연속 교체, 경기 경계를 넘는 노출, 중간 입장, 재시작과 기본 간판 복귀를 검증한다. 노출 중단·환불 정책은 구현 전에 확정한다.

#### 리더보드 · `PRD-UI-RANKINGS`

- 유저의 공개 닉네임·아바타·칭호와 순위를 제공한다. 도감의 레이서 순위와 구분한다. 기간, 최소 참가 수, 동점 규칙, 공개 동의를 스펙에서 결정한다.
- 집계 기간 경계, 취소 경기, 무기록 계정, 동률 페이지 이동을 검증한다. 개인 잔액·거래·Google 계정 정보는 공개 응답에서 제외한다.

### 보류

- [AI 레이서 생성](./261211113245APESRY-ai-prop-generation/spec.md) — 텍스트 입력, 외부 생성 비용, 후처리와 유저 모델 등록을 보류한다.
- [제작 레이서 출전과 로열티](./261211113243LYPB47-creator-race-entry/spec.md) — 우선 출전권과 제작자 보상을 보류한다. 기존 레이서 후원은 별도 계약으로 설계한다.

두 초안은 재검토용으로 남긴다. 도감의 유저 제작 필터, 내 레이서 전용 메뉴, 관리자 AI 비용 관리도 현재 출시 범위에 포함하지 않는다.

---

## 폴더 구조

```text
features/
├── README.md
├── (single) {feature-id}-{slug}/
└── (multi)  {component}/{feature-id}-{slug}/
```

---

## 새 기능 생성

```bash
# Single 프로젝트
npx lee-spec-kit feature user-auth

# Multi 프로젝트
npx lee-spec-kit feature --component app user-profile
```

CLI는 내장 템플릿으로 Feature 문서를 생성하고 ID를 자동 부여합니다.

Feature는 PRD → idea → feature 흐름에서 실제 구현을 진행하는 실행 단위입니다.
여기까지 오기 전에는 요구사항이 `docs/prd/`에 정의되어 있고, 사전 탐색이 필요했다면 `docs/ideas/`에 정리되어 있는 상태를 권장합니다.

---

## 기능 ID 규칙

- 새 로컬 Feature ID는 UTC 생성 시각 `YYMMDDHHmmss` 뒤에 영문자로 시작하는 임의의 6자를 붙인 형태입니다. 폴더 이름 예시는 `261201153042K7M2Q9-user-auth`입니다.
- 기능명은 kebab-case이며 폴더 정렬 순서는 실행 순서를 의미하지 않습니다. 실행 순서는 로드맵의 선행 의존성으로 확인합니다.
- GitHub 모드는 UTC 시각 뒤에 최소 6자리로 패딩한 이슈 번호를 붙입니다. 기존 12자 로컬 ID와 F번호도 계속 인식합니다.

---

## Workflow 단계 확인

```bash
npx lee-spec-kit workflow-stage <feature-ref> --json
```

반환되는 `stage`, `nextAction`, `implementationAllowed` 값을 현재 워크플로우 상태로 사용하세요.

Plan 검수 또는 승인 전에 Schema 2 `Curated Documentation Impact`를 완료합니다. 네 기본 영역을 모두 판정하고, 프로젝트별 추가 영역이 적용될 때만 typed `Additional Curated Impacts`를 사용합니다. 추가 영역의 명시적인 `NONE`은 해당 범주가 없음을 검토했다는 증거입니다. 모든 `UPDATE` 또는 `ADD` 대상은 하나 이상의 task `Docs`와 커밋된 Feature diff에 함께 있어야 합니다. 기존 프로젝트는 Feature별 검사를 신뢰하기 전에 한 번의 수동 baseline reconciliation을 수행합니다.

`experimental.openwiki=true`여도 Feature 리뷰에는 Plan이 선언한 curated target을 전달하고 코드·제품 의도와 대조합니다. 생성 Wiki와 receipt는 필수 입력이 아닙니다. local은 통합 검증 후 cleanup 전에 `knowledge_sync`의 `knowledge publish`를 실행합니다. GitHub는 `knowledge ci`로 준비한 기준 브랜치 CI에서 revision별 artifact를 게시합니다. 생성 실패 시 코드 머지와 마지막 정상 게시본을 유지합니다.

Plan 검수가 활성화되면 계획 단계는 `plan Review → fresh 읽기 전용 Plan 검수 → plan 승인` 순서로 진행됩니다. 검수는 반환된 `specHash`와 `planHash`에 묶이며 두 문서 중 하나의 내용이 바뀌면 기존 evidence가 무효입니다. reviewer는 문서를 수정하지 않고 Verification Contract와 테스트 결정을 점검합니다.

`tasks.md`의 최종 완료 체크박스 3개에는 `lee-spec-kit:completion:*` HTML marker가 있습니다. 사용자에게 보이는 문구는 바꿔도 되지만 각 체크박스 라인의 marker는 유지하세요. `workflow-stage`는 marker를 machine-readable identity로 우선 사용하고, 기존 프로젝트 호환을 위해 marker가 없으면 이전 canonical 문구를 fallback으로 인식합니다.

Feature agent review가 활성화된 local workflow의 완료 흐름은 `feature review → implementation_approve → feature_verify → local_merge → local_cleanup → done`입니다. 태스크 리뷰가 활성화되면 각 태스크는 `DOING → REVIEW → task review → DONE`을 거칩니다. 검사 실패 시 구현이 허용된 `feature_remediation`으로 이동합니다. `local-ff`는 검증된 Feature SHA만 옮기고, `local-squash`는 통합 tree가 검증된 Feature tree와 같아야 합니다. 둘 다 cleanup 후에만 `done`입니다. cleanup이 끝난 Feature는 기록된 통합 커밋이 현재 base의 조상으로 남아 있는 한 후속 Feature가 base를 전진시켜도 `done`을 유지합니다.

`workflow.agentExecution.task.enabled=true`이면 각 `task_execute`가 설정된 서브에이전트 모델·추론도·안정적인 태스크 ID·구현 작업 경로·machine-readable `workerContract`와 versioned `delegationContext`를 반환합니다. 이 컨텍스트에는 정확한 태스크 블록, Acceptance, Verification Contract, 필수 Feature 문서와 조건부 참조가 들어 있으며 worker에게 변경 없이 전달합니다. worker는 `workflow-stage`를 재호출하거나 다시 위임하지 않고 직접 실행합니다. 계획되지 않은 영구 테스트를 추가하지 않으며 프로젝트 코드와 태스크 범위 검사만 담당합니다. 메인 에이전트가 문서 동기화, 태스크 전환, 커밋, 승인, 원격 작업을 소유하고 공식 hook은 메인 에이전트가 workflow를 `task_commit`으로 전진시키기 전까지 커밋을 차단합니다.

remediation 커밋이 추가되면 기존 검증과 local merge 승인은 무효입니다. Pre-PR review가 활성화되어 있다면 변경된 diff의 review evidence를 갱신하고 새 tip을 검증한 뒤 local merge 승인을 다시 받습니다.

---

## PRD 요구사항 추적 (권장)

- PRD 문서(`docs/prd/*.md`)에 `PRD-FR-001` 또는 `PRD-SCOPE-V1-DESKTOP-EDITOR` 같은 `PRD-*` 요구사항 ID를 부여하세요.
- `tasks.md`의 각 태스크 라인에 `[PRD-FR-001]` 또는 `[PRD-SCOPE-V1-DESKTOP-EDITOR]` 태그로 연결하세요. PRD와 무관한 태스크는 `[NON-PRD]`를 사용하세요.
- `[NON-PRD]`는 refactor, 테스트 전용 작업, tooling, rename, cleanup 같은 내부 구현 작업에만 사용하세요.
- 변경이 사용자 동작, acceptance criteria, 범위를 바꾸면 PRD를 먼저 갱신하고 태스크도 `[PRD-...]`로 다시 연결하세요.
- 단, 태스크 문서에서 PRD ID를 임의 생성하지 않습니다. 먼저 PRD 원문에 정의하고, 레거시 문서는 원문 ID backfill 후 연결하세요.
- 추적성은 `spec.md`의 `PRD Refs`와 각 태스크 라인의 PRD 태그를 유지해 검토 가능하게 만드세요.

---

## 변경 프로토콜 (기능 진행 중 요구사항/범위 변경)

중간 변경이 생기면, “어디를 고쳤는지”와 “무엇을 업데이트했는지”가 문서로 남아야 합니다.

- 변경은 **새 태스크로 추가**합니다. (`[DONE]` 태스크를 고치지 말고 새 태스크를 만드세요)
- 이 동기화 중 `tasks.md`에는 내부 marker로 `대기 중 변경 요청` 필드가 잠시 들어갈 수 있습니다. 새 태스크와 관련 문서에 반영이 끝나면 값을 비우세요.
- 변경 태스크에는 `[PRD-...]` 또는 `[NON-PRD]` 태그를 반드시 붙입니다. (권장: `[CHANGE]` 태그 추가)
- 내부 검토로 시작했더라도, 최종적으로 사용자 요구/동작 변경이 되면 `[NON-PRD]`로 남기지 않습니다.
  - `docs/prd/*.md`를 backfill/수정
  - `spec.md`의 `PRD Refs` 갱신
  - 태스크를 `[PRD-...]`로 재태깅하거나 대체 태스크 추가
- 변경이 PRD/스펙/설계에 영향을 주면 아래도 함께 갱신합니다:
  - `docs/prd/*.md` (요구사항 ID 추가/수정/Deprecated)
  - `spec.md` (`PRD Refs`, 스코프/AC)
  - `plan.md` (아키텍처/테스트 전략)
  - `decisions.md` (왜 바뀌었는지 + Evidence)

---

## Unmanaged Docs 산출물

외부 에이전트 워크플로우는 canonical lee-spec-kit docs surface 밖에 문서를 만들 수 있습니다.
대표 예시는 아래와 같습니다.

- `docs/plans/*.md`
- `docs/superpowers/*`
- 다른 스킬이 만든 별도 top-level docs 폴더

Feature가 이미 진행 중이라면, 이 파일들은 활성 워크플로우 SSOT가 아니라 staging/reference 산출물로 취급합니다.

- 의도된 추가 엔트리라면 `.lee-spec-kit.json`의 `allowedDocsEntries`에 등록합니다
- 계획/참고 산출물이라면 active feature 실행 전에 먼저 정규화합니다
- `commit-audit`는 staged된 unmanaged docs 또는 비정규 feature 문서가 정규화/allowlist되기 전까지 커밋을 막습니다

- 사용자 요구/범위/Acceptance Criteria는 `spec.md`로 옮깁니다
- 아키텍처/파일 구조/테스트 전략은 `plan.md`로 옮깁니다
- 실제 실행할 작업 항목은 `tasks.md`로 옮깁니다
- 대안 비교, 선택 이유, 트레이드오프는 `decisions.md`로 옮깁니다

공용 산출물을 기록용으로 남겨두는 것은 괜찮지만, feature-local 문서와 충돌하면 Feature 폴더 문서를 기준으로 봅니다.

---

## 상태 용어 정리

| 구분 | 필드 | 값 |
| --- | --- | --- |
| 문서 상태 | `spec.md`/`plan.md`의 `상태`, `tasks.md`의 `문서 상태` | `Draft` \| `Review` \| `Approved` |
| Plan 검수 상태 | `plan.md`의 `Plan 검수` | `Pending` \| `Running` \| `Done` |
| Plan 검수 Evidence/Decision | `Plan 검수 Evidence` / `Plan 검수 Decision` | evidence 경로와 `결정: approve\|changes_requested\|blocked ...` |
| Plan 검수 target | `Plan 검수 Spec Hash` / `Plan 검수 Plan Hash` | `workflow-stage`가 반환한 현재 내용 hash |
| 이슈 문서 상태 | `issue.md`의 `상태` | `Draft` \| `Ready` |
| PR 문서 상태 | `pr.md`의 `상태` | `Draft` \| `Ready` |
| PR 리뷰 상태 | `tasks.md`의 `PR 상태` | `Review` \| `Approved` |
| Pre-PR 리뷰 상태 | `tasks.md`의 `PR 전 리뷰` | `Pending` \| `Done` |
| Pre-PR 리뷰 Evidence | `tasks.md`의 `PR 전 리뷰 Evidence` | 근거 링크/로그/문서 경로 |
| Pre-PR 리뷰 Decision | `tasks.md`의 `PR 전 리뷰 Decision` | `결정: approve|changes_requested|blocked ...` |
| Pre-PR 리뷰 target | `PR 전 리뷰 Head` / `PR 전 리뷰 Tree` | `workflow-stage`가 반환한 현재 SHA/tree |
| PR 리뷰 Evidence | `tasks.md`의 `PR 리뷰 Evidence` | 근거 링크/로그/문서 경로 |
| PR 리뷰 Decision | `tasks.md`의 `PR 리뷰 Decision` | `결정: ...` (또는 `decision: ...`) |

---

## Agent review 체크리스트

Plan/task/Feature 리뷰는 `workflow-stage --json`이 반환한 모델·추론도·정확한 target 설정으로 fresh context의 읽기 전용 서브에이전트에게 맡깁니다. Plan은 현재 spec/plan 내용 hash를, 태스크는 해당 checkpoint 범위를, Feature는 base부터 Feature tip까지를 검토합니다. 서브에이전트는 코드나 문서를 수정하지 않고 결함 중심 finding만 반환하며, 메인 에이전트가 finding 반영과 evidence 기록을 담당합니다. 특정 이름의 리뷰 스킬은 요구하지 않습니다.

---

## 각 파일 역할

| 파일           | 역할                       | 작성 시점      |
| -------------- | -------------------------- | -------------- |
| `spec.md`      | **무엇을, 왜** 만드는지    | 기능 정의 시   |
| `plan.md`      | **어떻게** + Verification Contract | 스펙 승인 후   |
| `tasks.md`     | 구체적인 작업 목록         | 계획 승인 후   |
| `issue.md`     | 이슈 초안 + 이슈 상태(`Draft/Ready`) | 이슈 생성 전/생성 시 |
| `pr.md`        | PR 초안 + PR 상태(`Draft/Ready`) | PR 생성 전/생성 시 |
| `decisions.md` | 기술 결정 + 판단 근거(Trace) + 증거 링크(ADR) | 개발 중 수시로 (DOING 시작 / DONE 직전 / 머지 후) |
