# Implementation Plan: announcer-sync

## 개요

- **기능 ID**: 261215083519FASNMK
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261215083519FASNMK-announcer-sync/decisions.md
- **Plan 검수 Decision**: 결정: changes_requested — 게시 롤백 및 연장 음성 검증 보완
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: c6bad3403f6471b7dc4cf53e7646451b0a82731ebeed9856087fed182d5b6013
- **Plan 검수 Plan Hash**: 9f4590975ccecc857d564048597dcd4b501b4a663ad246d12ff7e8c333e848d7

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 공통 | TypeScript 순수 함수와 기존 클립 카탈로그 | Node 경주 실행기와 브라우저에서 같은 ID·길이·경기 시간 단위를 사용 |
| 저장 및 전달 | PostgreSQL 17, Drizzle, 기존 current JSON과 race SSE | 재시작·소유권 교대와 재접속에도 같은 순서 복원 |
| 재생 | 기존 Web Audio, 경기 시계와 보간 화면 | 음성 설정·음량 감쇠와 화면 일치 유지 |

## 아키텍처

1. T01. 공유 모듈에 브라우저 의존성 없는 음성 메타데이터와 버전 있는 중계표 생성기를 둔다. 단계별 경기 기준 시각(ms), 사건 키, 우선순위, 클립 ID와 지연·구간을 결정한다. 경기 ID·상황·순환 번호로 재현 가능한 섞기를 하고 실제 경기 난수나 개인 정보는 사용하지 않는다. 상황별 남은 ID 순서와 직전 선택을 이어받는다. 사용 가능한 미사용 후보를 먼저 소비하고 시간이 부족한 후보는 보류한다. 남은 후보가 모두 부적합하면 가능한 후보로 재순환하되 직전 대사 외에 적합한 것이 있으면 그것을 우선한다. 전체 후보 중 하나만 맞으면 반복 허용, 아무것도 안 맞으면 생략한다. 호명은 별도이며 우승 도입·축하는 각각 순환한다. 최종 채택한 공통 발화만 소비한다.
2. 프레임 호출 횟수 대신 공개 사건의 시간순과 기존 경기 시각 변환을 사용한다. 동시에는 기존 우선순위와 안정적인 사건 순서를 적용한다. 베팅 개시·10초 전·마감, 확정 후 3초 이상 남은 카운트다운, GO, 1초 탈락 묶음과 잔여 인원, 정규 60초 초과, 최고 강도 충돌 간격과 8초 침묵을 반영한다. 조합의 간격까지 포함해 다음 필수 안내와 겹치지 않게 한다. 마지막 탈락은 빼고 공식 결과는 진행 중 발화를 끊는다.
3. T02. races에 nullable 버전별 JSONB 열 하나를 추가한다. 기존 편성 잠금에서 직전 경기의 비공개 순환 상태를 이어 받아 베팅 단계 중계표를 기록한다. 게시 전 검증된 원본 충돌에서 필요한 틱을 추려 외부 파일 분리와 관계없이 게시 입력으로 전달한다. 유효한 시도 채택 트랜잭션에서만 출발·주행을 추가하고 공식 finish에서만 우승을 추가한다. 취소 시 베팅 안내 이외에 진행하지 않는다. 롤백·늦은 응답·중복 POST·재시도·재시작은 같은 단계를 다시 소비하지 않는다. 이전 버전 또는 빈 행은 다음 신규 편성에서 초기화한다.
4. current와 SSE는 같은 허용 목록으로 공개한다. BETTING·게시 전 LOCKED에는 베팅 안내만, 게시 후에는 이미 공개된 경기 시간·탈락·충돌 자료에서 알 수 있는 부분만 제공한다. 결과 전 우승 호명·순위·비공개 상태·미공개 사건은 제외한다. CANCELLED·WAITING에는 활성 중계가 없다. 경기별 식별자·시각·알려진 클립만 사용하고 내부 JSON이나 임의 URL은 전달하지 않는다. 별도 타이머 방송·청취 이력은 없다.
5. T03. 동일 시각의 중계표를 경기 시계에 맞춰 읽고 로컬 난수·발화 성공 이력에 따른 재선택을 없앤다. 화면에 표시된 사건·GO·공식 우승 전에는 발화하지 않는다. 최초 진입·복귀 시 현재까지를 소비 처리하고 정상 연속 전환의 새 베팅·결과는 한 번만 허용한다. 동일 경기 단계 확장 시 기존 키를 유지하고 오래된 응답을 버린다. 음소거·음원 누락·지나간 시점은 대체 없이 건너뛴다. 조합 전체 준비 후에만 시작하고 끊김·오류 시 감쇠와 노드를 정리한다. 구버전·잘못된 표는 음성만 생략하고 다른 소리·영상은 유지한다.

## 파일 구조

- T01 — src/shared/announcer/ 공통 계약·계획기·음성 자료, src/features/arena-playback/audio-catalog.ts 호환 내보내기, tests/race-announcer.test.ts.
- T02 — src/shared/db/schema.ts, drizzle/ SQL·메타데이터, src/features/race-lifecycle/{publication,store,current.server,snapshot,stream}.ts 및 게시 입력 전달부, tests/race-{publication,lifecycle,stream}.test.ts, docs/prd/race-lifecycle-overview.md.
- T03 — src/features/arena-playback/{sync,announcer,arena-audio}.ts 및 해당 재생 호출부, tests/race-{announcer,arena-audio}.test.ts, docs/prd/treadmill-arena-prd.md.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에서 경기별 선택과 기기별 출력 분리, 상태 저장과 공개 경계를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 경기 간 반복 규칙과 중계 실패 동작, 편성·게시·결과별 저장과 current/SSE 추가 필드 및 구버전 호환을 반영한다. 설치·접속·배포 절차는 유지한다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

운영 절차·인증·디자인·음원 사용 정책은 기존 계약과 일치한다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~5 전체, 다중 접속과 연속 경기, 재시작 및 단계 전환.
- **전제조건**: 같은 경기와 시간 자료, 정상 재생 가능한 로컬 카탈로그.
- **성공 후 보장**: 공통 사건과 예정 시각·클립 순서가 같고 충분한 후보에서 경계 반복이 없다.
- **중요한 실패 후 보장**: 누락·취소·재시도는 잘못된 발화, 감쇠 잔류, 중복 소비, 미공개 결과 유출을 일으키지 않는다.
- **의도적으로 지원하지 않는 사례**: 기기별 물리 출력 지연 보정, 구버전 경기 소급 중계.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| T01 AC-1·3·4·5 | UPDATE | 계획기 단위 | 순환 경계·단일 후보·시간 충돌 | 수기로 정한 사건 시각, 4개씩 집합 일치와 4·5번째 불일치, 탈락 8종, 우승 각 부품별 횟수 |
| T02 AC-1·3·4 | UPDATE | 게시·단계·스트림 통합 | 재시도 이중 소비와 조기 노출 | 공개 단계별 허용 필드 표, 파일 분리 전후 틱, 실제 저장 행과 재조회 비교 |
| T03 AC-1~5 | UPDATE | 플레이어·오디오 통합 | 프레임별 분기, 누락 후 재추첨, 중복 감쇠 | 고정 중계표와 모의 AudioContext 시작·정지·gain 기록 및 탭별 출력 대조 |

### 의도적으로 제외하는 테스트

새 영구 테스트 파일·도구, 청감 품질 평가, 원격 배포와 실제 계정 사용은 제외한다. 기존 테스트 파일을 보강하고 DB와 브라우저 확인은 임시 환경을 쓴다.

### 검증 실행

- **구현 중**: pnpm install --frozen-lockfile 후 T01은 pnpm exec tsx --test tests/race-announcer.test.ts 로 연속 5경기, 한 경기 각 5회 충돌·분위기, 1초 묶음 경계와 두 명 우선, 60초 경계와 연장 3배속, 단일·시간 부족 조건을 확인한다. T02는 pnpm exec tsx --test tests/race-{publication,lifecycle,stream}.test.ts 및 pnpm build:race 로 지연·취소·게시·공식 결과, 누락·분리 충돌, 재접속과 이전 버전을 확인한다. T03은 pnpm exec tsx --test tests/race-{announcer,arena-audio}.test.ts 로 30/60fps와 시점 차이, 늦은 입장·중복 수신·새로고침·무음 복귀·조합 누락·우승 중단 및 최신 음량 복원을 비교한다.
- **태스크 완료 전**: 매번 pnpm lint 및 pnpm typecheck. T02는 pnpm db:generate 후 diff 검토, 전용 임시 PostgreSQL 17 DB에만 DATABASE_URL을 지정해 pnpm db:migrate 및 재적용한다. 직전 스키마 복제본에서 새 열 충돌을 유도해 부분 변경·이력 불변을 확인하고 충돌 해소 후 재적용한다. 시드 후 실제 store 편성→게시→완료→재편성에서 재시작·무효 시도·취소·이전 행의 순환 상태와 공개 응답을 대조한다.
- **Feature 완료 전**: pnpm test:race, pnpm build 및 설정된 local verify 전체 검사. 로컬 실제 결과와 모사 결과를 구분해 기록한다.
- **수동/UI 검증**: T03 임시 Playwright 두 탭에서 동일 로컬 경기 입력과 다른 카메라로 Web Audio 호출을 캡처해 클립 ID·순서·예정 경기 시각을 비교한다. 한 탭만 음원 요청 실패 후 감쇠 생략과 다음 공통 발화를 확인한다. 홈은 중계가 없고 설정의 아나운서 음량은 독립적이어야 한다.
- **전체 테스트 필요 여부**: Yes — 경주 저장과 공개 스트림, 재생 경로를 함께 변경한다.

#### 검수 반영 시나리오

- T02 격리 DB에서 같은 경기 ID·시계·게시 입력·순환 상태를 고정해 정상 한 번의 결과를 보관한다. 동일 초기 상태의 별도 복제본에서는 중계표 UPDATE 직후 커밋 전 지연 제약 트리거로 예외를 일으킨다. 별도 연결로 상태·revision·게시 URL·중계표와 순환 상태가 직전 값 그대로인지 확인한다. 예외를 해제하고 같은 유효 시도로 재시도한 결과와 다음 편성 순서를 정상 단일 실행과 대조한다.
- T03 tests/race-arena-audio.test.ts 및 브라우저에서 60초 전후를 가로지르는 입력으로 경기 진행만 3배속인지 확인한다. 음성 소스마다 playbackRate.value === 1이고 속도 자동화가 없는지 검사한다. Web Audio 시계의 실제 시작 시각과 재생 길이·offset·조기 stop을 반영한 종료 시각으로 구간을 정렬해 앞 종료가 다음 시작 이하인지 확인한다. 우승으로 끊긴 발화의 예약 파트도 다시 시작하지 않아야 한다.

## 관련 문서

- [Spec](spec.md) · [결정](decisions.md) · [작업](tasks.md) · [경기장](../../prd/treadmill-arena-prd.md)
