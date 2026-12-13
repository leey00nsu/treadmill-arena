# Implementation Plan: arena-announcer

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261213131007K5L4BH
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-13
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261213131007K5L4BH-arena-announcer/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: approve — 우승 전환 및 음원 교체 검증 계약 확인
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 5b43d98dec02bf40fe3ab8518fc2f7b82a4d0f3f04d9cca7cf7947c43af49d89
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: a845b0402482be525f1f7e3752028938d4566fa0e177c434007df01582583191
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 관전 | 기존 TypeScript, React, ArenaFrame 및 RaceSnapshot | 관전 시계와 서버 공개 단계 유지 |
| 재생 | 기존 EffectAudio의 Web Audio API, 로컬 MP3 | 한 오디오 컨텍스트에서 믹싱과 음성 연결 |
| 설정 | 기존 픽셀 설정 모달, 브라우저 localStorage | 기존 동작 감소 옵션과 분리하고 계정 없이 유지 |
| 검증 | node:test, tsx, FFmpeg, 브라우저 | 기존 race 테스트 수집 경로와 실제 음원 확인 |

## 아키텍처

### 01 · 정적 자산 (AC-9~10)

[청취 시안](artifacts/change-report.html)의 files 및 tracks 데이터에서 키로 추출한다. 임시 폴더나 외부 호출에 의존하지 않는다. 일반·우승 12쌍은 카탈로그의 고정 racerId와 대조한다. 상황 45종은 역할별로 분리하고 ko, variant1/2, 비교용 BGM 네 곡은 제외한다. 대기는 Coin Flip Club, 경주는 Last One Rolling, 공식 우승은 보고서 audio#victory의 Gold Cartridge로 고정한다. 음질을 유지하며 MP3 태그·표지를 제거하고 브라우저 디코딩 길이, 곡별 보정값과 반복 경계를 확인한다. 시작 클립은 0, 0.61, 1.29, 2.01초 부근 무음에서 네 구간을 구분한다. 조합은 도입 뒤 180ms, 이름 뒤 55ms를 기준으로 실제 길이를 합산한다.

### 02 · 오디오 경계 (AC-7~8)

arena 모드만 기존 EffectAudio 출력 앞에 BGM·효과음·관중·아나운서 GainNode를 둔다. 모터와 충격 혼합은 효과음, 우승 팡파르는 효과음, 단체 환호 및 기존 150ms 반응 집계는 관중으로 보낸다. 효과음이 0이어도 우승 환호 선택은 독립한다. home의 클릭 전용 로딩과 showcase 기본 API는 유지한다. shared는 도메인 이벤트를 모르며 음원 경로·길이와 범용 재생 명령만 받는다.

전체 무음은 네 값과 별도다. 현재 단일 값은 메모리에만 있으므로 기존 양수 값 또는 직전 양수(기본 50)를 효과음과 관중에 승계한다. 저장 전 최초 무음, BGM 40, 아나운서 90을 사용한다. 전용 버전 키에 네 정수와 무음 상태를 저장한다. 손상·접근 거부 시 안전한 기본값과 메모리로 동작한다. 저장값이 있어도 브라우저 허용 전에는 재생하지 않는다. 사용자 입력에서만 context를 시작·재개하고 거부 시 설정에서 재시도한다. 전체 무음 해제는 각 값을 복원하며 개별 0은 그 채널만 즉시 차단한다. 키보드와 터치가 가능한 이름·현재값 있는 슬라이더를 쓴다.

### 03 · 사건 판정 (AC-1~6, 8)

경기장 소유의 순수 판정기가 동기화된 이전·현재 시각, 단계, 경기 ID, 관전 프레임, 공개된 탈락 시각, 충돌 및 공식 승자, 가용 클립과 주입된 난수를 받는다. 기존 ArenaEvents 시각 효과와 별도로 사건 키, 발화 가능 시각, 마감, 우선순위, 클립 순서를 만든다. 키는 경기 ID와 사건 종류 및 틱·대상을 조합한다. 카메라 전환과 렌더러 재생성에도 유지한다. 첫 접속·재연결·재활성화·탭 복귀는 현재까지 소비 처리하고, 시간 역행은 진행 상한을 되감지 않는다. 정상적인 다음 경기 전환은 베팅 개시를 한 번 허용한다.

- BETTING 개시, 마감 10초 전 경계, 실제 마감 전환을 분리한다. LOCKED에서 출발 시각이 확정돼 3초 이상 남고 음성이 준비된 경우만 정수 초 경계를 따른다. 각 숫자마다 경기와 시작 시각을 재확인한다. 실제 화면 출발 조건 전에는 스타트를 예약하지 않는다. 지연·취소·시각 변경은 남은 구호를 폐기하고 짧은 준비 시간에는 실제 출발 한마디만 허용한다.
- viewingSecondsAtTick으로 3배속 구간도 관전 초로 환산한다. 첫 탈락부터 1초 이내를 포함해 고정된 묶음을 만든다. 선계산한 시각은 묶음과 다음 발화 여유 계산에만 쓴다. 마지막 탈락이 그려진 뒤 생존 수를 확정한다. 최종 탈락은 생략하고, 두 명 잔류는 묶음보다 우선한다. 세 명 진입은 여유가 있으면 한 번만 알린다. 두 명 동시 탈락 전용 문구를 세 명 이상에게 쓰지 않는다.
- 정규 60초를 실제 넘어 주행할 때 한 번만 연장을 알린다. 기존 최고 충격만 허용하고 8초 이상 발화가 없는 주행 구간에만 분위기 멘트를 검토한다. 현재 상황과 일치하는 문구 중 직전 성공 문구를 제외하되 대안이 없으면 허용한다.
- 우승 > 출발·연장 > 두 명 잔류·묶음 > 단독 탈락·세 명 > 최고 충격 > 분위기. 다음 필수 경계 전에 맞는 조합만 고르고 낮은 발화는 쌓지 않는다. 출발·연장과 우승만 하위 발화를 중단한다. RESULT의 winnerRacerId와 complete 및 실제 우승 화면이 일치할 때 한 번만 발표한다. 중간 입장한 결과, 취소, 식별 실패 시 생략한다.

### 04 · 연결과 해제 (AC-1~10)

arena.tsx에서 단계 변경과 표시 상태를 관리하고 arena-stage.tsx의 drawn에서 serverTimeAt(sync, frame.at)과 실제 sample을 공급한다. 오디오가 화면·입력·SSE를 기다리게 하지 않는다. 활성화 후 현재 BGM과 임박한 구호, 출전 이름 및 상황 음원을 우선순위에 따라 제한된 동시 요청으로 준비한다. 완전히 준비된 조합만 AudioContext.currentTime에 이어 붙이고 재생 속도는 1이다. 음성 중에만 다른 세 채널의 별도 감쇠 이득을 약 46%까지 짧게 램핑하고 종료·중지·실패 시 최신 채널 값으로 돌아간다. 음성 0이나 디코딩 실패에는 감쇠하지 않는다.

공식 우승 공개 시 결과 경과 시간을 오프셋으로 승리곡을 반복 없이 한 번만 재생하고 마지막 0.6초를 감쇠한다. 이미 끝난 구간은 건너뛴다. 베팅·마감 대기·승자 없음·취소는 대기곡, 실제 출발부터 연장까지 경주곡을 반복한다. 곡 ID가 바뀔 때만 약 300ms 교차 전환하고 같은 단계 재수신은 재시작하지 않는다. 숨김·무음·이탈 시 예약과 재생을 멈춘다. 경기 전환과 취소는 과거 발화를 폐기하고 현 단계 곡만 유지한다. 세대 번호와 취소 신호로 늦은 로드와 종료 콜백이 새 재생을 덮지 않도록 한다. 이탈 시 연결과 노드를 해제한다. 개별 파일 실패는 그 소리만 건너뛰고 다음 유효 사건에서 재시도할 수 있다.

### 공식 우승 음악의 수명

D001의 관전 시계를 따른다. RACING에서 승리곡을 미리 준비한다. 유효한 RESULT와 공식 우승자가 확인되어야 경주곡에서 전환하며 카메라와 아나운서 음량에 의존하지 않는다. 관전 시각에서 raceEndsAt을 뺀 값을 초로 바꿔 0 이상, DISPLAY_MS 및 실제 음원 길이 미만일 때만 시작한다. 디코딩 완료 시에도 동기화 시점과 그 이후 경과 시간을 반영한다. BGM 채널에 연결하고 loop=false로 재생한다. 결과 음악의 마지막 감쇠 구간에 복귀하면 남은 시간에 맞게 이득을 제한한다. 라운드와 경기 ID로 중복을 막고 자연 종료 후 재시작을 금지한다. 탭 복귀와 BGM 재허용 시 남은 구간만 복원한다. 다음 라운드, 취소 또는 무음 시 이전 로드와 종료 콜백을 무효화한다. 음원 누락 시 다른 채널은 계속 동작한다.

## 파일 구조

- 01: public/pixel/audio/{announcer,bgm}/, src/features/arena-playback/audio-catalog.ts, tests/race-audio-catalog.test.ts
- 02: src/shared/ui/pixel/{effect-audio.ts,use-pixel-effects.ts,pixel-ui.tsx}, src/features/arena-playback/arena-settings.tsx 및 arena-settings.module.css, tests/race-audio-mixer.test.ts
- 03: src/features/arena-playback/announcer.ts, tests/race-announcer.test.ts
- 04: src/features/arena-playback/{arena.tsx,arena-stage.tsx,arena-audio.ts}, shared 오디오 연결부, tests/race-arena-audio.test.ts
- 05: public/pixel/audio/{announcer,bgm}/, src/features/arena-playback/{audio-catalog.ts,arena-audio.ts}, tests/race-{audio-catalog,announcer,arena-audio}.test.ts. PRD와 디자인 시스템의 결과 음악 규칙도 동기화한다.
- 기존 tests/race-cheer-display.test.ts, tests/pixel-effects.test.ts는 기존 계약 회귀 확인용이다. 서버·DB·리플레이 포맷과 의존성은 변경하지 않는다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 관전 시계와 재생 시계 분리, 중계 우선순위, 오디오 수명과 무음 정책을 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 경기장 단일 음량 요구와 음원 규칙을 갱신한다. 클라이언트 내부 변경이며 공개 프로토콜, 배포, 설정 변수와 시작 절차는 동일하다. 그 외 검토한 공용 문서에 알려진 불일치가 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:designs/design-system.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 경기장 네 음량, 전체 무음, 로컬 음원과 감쇠 규칙 |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~10 경기 흐름과 일치하는 음성 한 개, 단계별 BGM 및 독립 음량.
- **전제조건**: 정상 경기 스냅샷과 관전 프레임, 브라우저 소리 허용 및 해당 채널 양수.
- **성공 후 보장**: 화면을 앞서지 않고 과거 사건을 다시 읽지 않으며 음량과 현재 곡을 유지한다.
- **중요한 실패 후 보장**: 지연·취소·실패 시 과거 음성이나 감쇠가 남지 않고 나머지 경기와 소리는 정상이다.
- **의도적으로 지원하지 않는 사례**: 실시간 합성, 홈 중계, 미등록 레이서의 대체 호명, 브라우저 재생 정책 우회.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-9~10 | ADD | 단위 | ID 오연결·누락·미선정 곡 포함 | 기본 12종과 승인 목록 69+3, 원본의 키별 음성 대조 |
| AC-7~8 | ADD | 단위 | 무음 복구, 환호 누락, 감쇠 고착 | 모의 Web Audio 연결과 gain 기록, 저장 실패·이전 양수·0 입력의 명시적 기대값 |
| AC-1~6,8 | ADD | 단위 | 선행 구호, 중복, 잘못된 묶음 및 우승 | 고정 시각표와 예상 발화 ID 순서, 길이 제한 |
| AC-1~10 | ADD | 통합 | 늦은 콜백·오디오 중복과 화면 밖 재생 | 가짜 시계, 지연된 버퍼와 실제 단계 입력에 대한 시작·중지·복구 기록 |

### 독립 경계 사례

- 03의 tests/race-announcer.test.ts에서 매 사례를 별도 경기로 둔다. 60Hz 물리 시각 63초와 66초는 관전 61초와 62초이므로 한 묶음, 63초와 66.05초는 관전 61초와 62.0167초로 두 묶음이다. 물리 59.5초와 61.5초는 관전 59.5초와 60.5초로 정규·연장 경계를 걸친 한 묶음이다. 예상값은 상수로 고정하고 운영 변환 함수를 호출해 만들지 않는다. 묶음 판정과 연장 구호가 후순위 멘트를 생략하는 동작을 따로 관찰한다.
- 04의 tests/race-arena-audio.test.ts에서 연장 중 음성 소스의 playbackRate가 모두 1인지 확인한다. 공식 우승 조합의 이름만 디코딩에 실패하면 도입·호명·축하 모두 시작 0회, 감쇠 0회여야 한다. 발화 중 BGM과 관중 음량을 바꾼 뒤 취소하면 예약이 해제되고 최신 값으로 복원돼야 한다. 다음 발화 중 이전 종료 콜백을 강제로 전달해도 새 음성과 감쇠가 유지되고 새 발화 종료 때만 복원돼야 한다.

### 의도적으로 제외하는 테스트

- 외부 생성 API, 음성 취향 자동 채점, 물리 엔진 재계산은 제외한다. 실제 청취와 브라우저 권한은 수동으로 확인한다.

### 검증 실행

- **구현 중**: 01~04 순서로 파일 구조에 명시한 각 신규 파일을 pnpm exec tsx --test 뒤에 하나씩 지정해 실행한다. 01은 FFmpeg 전 파일 디코딩과 태그·길이·구간 대조, 02는 pnpm exec tsx --test tests/pixel-effects.test.ts tests/race-cheer-display.test.ts도 실행한다.
- **태스크 완료 전**: 각 작업 pnpm typecheck 및 해당 테스트 실행. 03은 4.55·4.58 및 10.80·11.00·11.58, 첫 사건 +1초와 +1초 초과, 60초 종료와 초과, 역행·중간 입장·취소·최종 두 명을 대조한다. 04는 pnpm test:race로 통합 검증한다.
- **Feature 완료 전**: workflow.featureChecks의 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting을 모두 실행한다. 신규 테스트는 기존 race-*.test.ts 수집 범위에 포함된다.
- **수동/UI 검증**: 02와 04에 360px 및 데스크톱 /arena에서 최초 무음, 키보드·터치, 채널별 0과 복원, 새로고침과 홈 클릭만 확인한다. 04에서 개발용 경기와 통제된 시각표로 마감·지연·취소·연장·우승, 60초 이상 반복, 음성 도중 설정 변경, 숨김·복귀·재접속, 파일 차단 후 진행을 대조한다. 화면·발화 시각과 곡 전환, 네트워크 요청, 오류 및 확인 한계를 decisions.md에 기록한다.
- **전체 테스트 필요 여부**: Yes — 공유 오디오와 경기장 변경에 대해 설정된 검사를 모두 수행한다. 수동 검증을 자동 검사로 대체하지 않는다.

### 추가 검증 — 우승과 중계 교체

05에서 pnpm exec tsx --test tests/race-audio-catalog.test.ts tests/race-announcer.test.ts tests/race-arena-audio.test.ts 및 pnpm typecheck를 실행한다. FFmpeg로 재생 파일 72개를 디코딩하고 태그와 무음 경계를 대조한다. RESULT +5초에 진입하면 소스 시작 오프셋은 5초이며 2초 늦게 디코딩되면 7초다. +15초에는 재생하지 않는다. 중복 이벤트와 자연 종료 뒤에는 추가 시작 0회, 아나운서 0%에서도 유효한 결과에 승리곡 1회, 취소 또는 무효 우승자는 승리곡 0회를 기대한다. 69개 중 SC-05 교체 28개와 기존 41개를 원본과 대조하고 새 카운트다운 네 구간과 GO 시각을 확인한다. 공식 결과 시작과 중복 수신, 중간 복귀와 종료 후 재수신, 취소·승자 없음·다음 베팅, 감쇠와 음소거를 가상 시계로 검증한다. 실제 브라우저에서 디코딩과 우승 장면 재생을 확인하고 전체 검사 절차를 반복한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
- Tasks: [tasks.md](./tasks.md)
