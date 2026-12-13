# Tasks: live-audience

> 추적 정보, 태스크 목록, 완료 조건, 테스트 실행 기록을 유지합니다. 실제 태스크는 모두 태스크 목록에 두고 태스크마다 ID, 구체적인 Acceptance, Checklist를 작성합니다. 인수 조건이나 검증 경계가 서로 다른 작업은 따로 검증할 수 있도록 나눕니다.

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
- **브랜치**: `feat/261213071122R798PS-live-audience`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261213071122R798PS-live-audience/decisions.md
- **Feature 리뷰 Decision**: 결정: changes_requested — 호버·말풍선 겹침 및 가로 화면 4건
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: d319ae8ff0234a2c872de2153ddd48a14909b8ba
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 555f6d0d95a2523061e68e3297c006b48927d460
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
    - (docs 디렉터리 기준 `docs:<path>` 또는 프로젝트 루트 기준 `project:<path>` 대상을 사용하거나 이 섹션을 생략)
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

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-01 활성 관중 중계와 창별 선착순 좌석 배정
  - Date: 2026-12-13
  - Acceptance:
    - AC-1·2·7·8의 연결·외형 및 10석 13명 선발과 퇴장 규칙이 일치하고 공개 이벤트에 계정·비공개 증표가 없다. 검증 결과는 decisions.md의 01 기록을 따른다.
  - Checklist:
    - [x] 기존 단일 SSE에서 초기 목록·변경·개인 연결 정보·외형 재검증·퇴장을 동기화하고 홈 구제 경계를 유지한다.
    - [x] 창별 좌석 선택과 2·11·13번 창의 퇴장 전후 명단 및 대기 구역을 구현하고 Plan 01 테스트·HTTP 확인과 중계 문서의 좌석 부분을 완료한다.
  - Docs:
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-02 홈과 경기장의 3면 픽셀 관중석과 내 자리 표시
  - Date: 2026-12-13
  - Acceptance:
    - AC-1·2·4·7·8에서 실제 3면 정원과 입장 순서, 내 자리 강조·가림·칭호 확인, 홈 무음이 세 시점과 모바일에서 유지된다. 검증 결과는 decisions.md의 02 기록을 따른다.
  - Checklist:
    - [x] 단일 구독에서 홈·경기장 상태를 연결하고 실제 관중으로 고정 그림을 교체한다. 3면 배치·투영·자원 해제를 확인한다.
    - [x] Plan 02 테스트와 세 화면 폭에서 만석·인증 변경·재접속을 확인하고 디자인 문서의 좌석 규칙을 동기화한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-03 좌석별 개별 응원과 화면 밖 방향 및 업적 조건 동기화
  - Date: 2026-12-13
  - Acceptance:
    - AC-3~6·8에서 10건 동시 응원은 발신자별 10개이며 화면 밖·대기 구역 방향, 위조 거절, 누적 응원 10회 문구를 확인한다. 검증 결과는 decisions.md의 03 기록을 따른다.
  - Checklist:
    - [x] 응원 POST·SSE·효과를 함께 전환하고 콤보와 고정 슬롯을 제거한다. 인증 도중 연결 해제와 세션 무효화·전송 지연별 만료·음향·동작 줄이기·본인 베팅 선택을 확인한다.
    - [x] 상점·공용 견본과 PRD·중계·디자인 문서를 맞추고 Plan 03의 DB·Chrome·회귀 검사를 수행한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-04 관중의 픽셀 동작과 경기별 반응, 발신자 이중 점프
  - Date: 2026-12-13
  - Acceptance:
    - 검증 완료. decisions.md의 04 관중 반응 검증을 따른다. AC-9·10 평상시 서로 다른 동작, 카운트다운·출발·강한 충돌·탈락·우승 반응을 재생한다.
    - AC-3·4·11 발신자 두 번 점프와 파티클, 민트 테두리 제거, 내 자리와 동작 줄이기를 확인한다.
  - Checklist:
    - [x] PRD와 디자인 시스템의 단일 점프·민트 강조를 수정하고 공용 효과 예시와 토큰·테마 영향, 홈과 경기장 동작 줄이기를 확인한다.
    - [x] 기존 경주 시계와 장면 이벤트로 관중 동작을 합성하고 좌석 투영과 칭호를 정렬한다.
    - [x] 응원 수명과 발신자 구분, 동작 줄이기 및 시점·복귀 회귀를 계획한 테스트와 브라우저에서 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-ENGAGEMENT] T-261213071122R798PS-live-audience-05 관중 환호 음원 다양화와 레이서 야유 문구 및 효과음
  - Date: 2026-12-13
  - Acceptance:
    - 검증 완료. decisions.md의 05 검증을 따른다. AC-5·12·13 응원 4개와 야유 4개를 구분하고 상점 조건을 ‘응원·야유 합산 10회’로 표시한다.
    - 단독 환호 3종·단체 환호 2종·야유 3종에서 직전 파일의 연속 재생을 피한다.
    - 경주 중 생존 레이서에게만 허용 문구를 보내고 응원과 야유에 계정당 3초 제한을 공유한다.
  - Checklist:
    - [x] PRD와 중계 계약, 디자인 시스템, 공용 UI와 개발 쇼케이스의 8문구 및 상점 잠금 조건을 동기화하고 기존 토큰·테마로 모바일 구분을 확인한다.
    - [x] ElevenLabs에서 단독 2종·단체 1종·야유 3종을 제작하고 기존 로컬 음원과 함께 길이와 음량을 검수한다.
    - [x] 문구 허용 목록, 경기장 조작부, 개별 말풍선과 오디오를 연결하고 무음·동시 입력·중복 수신을 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
    - docs:prd/race-lifecycle-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-ENGAGEMENT] T-261213071122R798PS-live-audience-06 응원 인원과 무관한 환호 3종 및 야유 2종 무작위 재생과 미사용 파일 제거
  - Date: 2026-12-13
  - Acceptance:
    - decisions.md의 06 검증 완료. 응원 한 건과 여러 건 모두 단독 1·단체 1·단체 2 중 하나, 야유는 야유 2·3 중 하나를 직전 파일 제외 후 무작위로 재생한다.
    - 단독 2·3과 야유 1은 프로젝트에서 제거하고 요청하지 않는다. 기존 혼합 반응 규칙과 우승 환호를 유지한다.
  - Checklist:
    - [x] 재생 후보와 프리로드를 정리하고 제거된 세 MP3와 기존 참조를 확인한다.
    - [x] PRD와 디자인 시스템을 갱신하고 기존 문구·테마·쇼케이스 호환 및 고정 난수·브라우저 검증을 수행한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-07 관중 칭호를 호버·터치·응원 중에만 표시
  - Date: 2026-12-13
  - Acceptance:
    - AC-2·9·14 본인 포함 평상시 칭호와 등급색 막대가 없고 노란 테두리와 나 표시는 남는다.
    - 포인터가 올라간 좌석, 터치로 연 상세, 응원·야유 중 발신자의 장착 칭호만 보인다. 표시 사유가 모두 끝나면 숨긴다.
  - Checklist:
    - [x] 관중석·말풍선과 기존 상세 창을 연결하고 내 자리, 시점 전환, 움직임 줄이기 및 미장착 상태를 검증한다.
    - [x] PRD와 디자인 시스템을 갱신하고 공용 UI·토큰·테마·쇼케이스 영향을 확인한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-08 응원·야유 말풍선에 칭호와 공개 닉네임 함께 표시
  - Date: 2026-12-13
  - Acceptance:
    - AC-15 기본 첫 줄은 [칭호] 닉네임, 둘째 줄은 레이서와 반응 문구다. 미장착·좁은 폭에서 빈 괄호 없이 닉네임을 우선한다.
  - Checklist:
    - [x] 서버가 확정한 공개 닉네임만 반응에 포함하고 자동 별칭·개인정보 제외를 검증한다.
    - [x] 모바일·PC, 대기자·동시 반응·미장착·긴 이름에서 두 줄 배치와 기존 칭호, 수명, 본인 표시를 검증한다.
  - Docs:
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-LIVE-AUDIENCE] T-261213071122R798PS-live-audience-09 첫 Google 로그인 랜덤 닉네임 부여와 관중 호버 이름표
  - Date: 2026-12-13
  - Acceptance:
    - AC-18 형용사와 동물 또는 식물에 #세 자리를 붙여 10자 이내로 발급하고 기존 이름은 보존한다.
    - AC-17 첫 Google 로그인 성공 즉시 고유 닉네임이 존재하며 재로그인은 기존 이름을 유지한다.
    - AC-16 경기장 관중 호버 시 [칭호] 닉네임 한 줄, 미장착 시 이름만 표시하고 게스트와 평시에는 숨긴다.
  - Checklist:
    - [x] 동물·식물 단어 목록, 0 채움과 중복 재시도, 기존 이름과 새 형식의 호버·응원·프로필 표시를 검증한다.
    - [x] 로그인 직후 DB, 재로그인과 동시 로그인, 첫 직접 설정과 호버를 검증한다.
    - [x] 공개 이름을 해당 관중에 한정해 확인하고 자동 별칭·명단·퇴장·입력 전환을 검증한다.
    - [x] 호버 중 응원·야유 중복 방지, 종료 복귀, 긴 이름과 가장자리, 상세와 홈 회귀를 확인한다.
  - Docs:
    - docs:prd/authentication-overview.md
    - docs:prd/treadmill-arena-prd.md
    - docs:prd/race-lifecycle-overview.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

## Repository Knowledge (완료 비차단)

- **Policy**: `.lee-spec-kit.json`의 `experimental.openwiki`에서 파생
- **Lifecycle**: Feature 완료는 OpenWiki를 기다리지 않습니다. `knowledge ci`가 만든 예약/수동 CI가 통합된 project revision에서 저장소 단위 Knowledge를 갱신하며, 상태는 해당 workflow 실행과 PR에서 별도 확인합니다.
- **Output**: 생성 Wiki와 OpenWiki 실행 metadata는 Feature 커밋·리뷰에 넣지 않습니다.

---

## 완료 조건

> ⚠️ 아래 항목은 **최종 확인 체크리스트**입니다. 실제로 확인/실행한 뒤에만 체크하세요.

- [x] 모든 태스크가 `[DONE]`이며, 각 태스크의 `Acceptance` 검증 및 `Checklist` 체크 완료 <!-- lee-spec-kit:completion:all-tasks -->
- [x] 테스트 실행 및 통과 (아래에 명령어/결과 기록) <!-- lee-spec-kit:completion:tests -->
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm lint` | 2026-12-13 | PASS  |
| `pnpm typecheck` | 2026-12-13 | PASS  |
| `pnpm build` | 2026-12-13 | PASS  |
| `pnpm test:auth` | 2026-12-13 | PASS 7 |
| `pnpm test:props` | 2026-12-13 | PASS 20 |
| `pnpm test:race` | 2026-12-13 | PASS 176 |
| `pnpm test:wallet` | 2026-12-13 | PASS 8 |
| `pnpm test:betting` | 2026-12-13 | PASS 3 |
| `pnpm exec tsx --test tests/pixel-effects.test.ts` | 2026-12-13 | PASS 23 |
| `pnpm test:wallet:db` | 2026-12-13 | PASS 12 |
| `pnpm test:betting:db` | 2026-12-13 | PASS 24 |
| `pnpm test:profile:db` | 2026-12-13 | PASS 6 |
| `pnpm test:collection:db` | 2026-12-13 | PASS 7 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:dc413607050d6298f73c574f8ded6aa63ee8a1dfca71572a78763e5cef2f57b3 -->
