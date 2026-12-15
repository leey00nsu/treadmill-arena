# Implementation Plan: arena-round-transition

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261215051338U8ALPV
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-15
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261215051338U8ALPV-arena-round-transition/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 출발 경계와 경기 독립성, 최초 표시 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: acc2658e2041d054f1e3002e7d7aff344f097adc4f052dd076a7f4522431cb61
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 29b45b3d7ae2dba3b08b2db51f2bab818f3eb4cff2e3c48bc9d1537d8d6a5454
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 화면 | 기존 React, Three.js, TypeScript | 페이지별 캔버스와 픽셀 패스를 유지한다 |
| 낙하 | 중력과 반발계수를 사용하는 수직 운동 방정식 | 정지 레인에서 접촉 시각과 반동을 직접 계산해 낮은 FPS에서도 동일한 위치를 얻는다 |
| 중계 | 기존 SSE와 서버 시계, Rapier 리플레이 | 공개된 경사·탄성·마감·출발 정보로 충분하다. 새 패키지나 서버 계약 변경은 없다 |

## 아키텍처

1. AC-1·5. 페이지 단위로 renderer, 후처리, RAF, 크기 관찰자, 관중석과 전광판을 소유한다. 라운드 변경은 같은 인스턴스에 전달한다. 모델은 페이지별 racerId와 GLB URL로 로드 중 Promise까지 공유한다. 현재 출전자 우선, 첫 유효 화면 뒤 나머지 기본 12종 중 공개 URL 확인 가능분을 유휴 시간에 순차 준비한다. 비공개 명단을 추측하지 않는다. 다음 라운드 요청은 대기 작업보다 우선한다. 실패 항목만 제거하고 재시도한다. 장면에서 빌린 모델 분리와 캐시의 최종 dispose를 분리한다. 페이지 종료 시 fetch와 예약 작업을 취소하고 늦은 parse 결과도 한 번만 해제한다.
2. AC-1~6. arena와 landing 양쪽에서 round key 및 조건부 렌더링에 의한 무대 재마운트를 없앤다. audience 교체는 최신 참조로 전달하고 연결 교체 때 이전 비공개 관중 상태를 즉시 지운다. raceId와 준비 세대로 오래된 콜백을 무효화한다. 동일 경기 단계 갱신은 준비 재시작 없이 처리한다. 경기별 벨트·레일·배치·이름표를 준비한 뒤 한 프레임에 교체하고 기존 트랙 전용 자원만 해제한다. 대기 중에는 마지막 결과임을 명시하고 기존 이름표와 상호작용은 끈다. 새 베팅은 서버 기준 즉시 허용한다.
3. AC-2·3·4·6. 15초 결과와 취소 고지, 최종 낙하, 우승 시점은 유지한다. WAITING은 무대와 대기 안내를 함께 유지한다. 실제 연결 중단·배포 동결·WebGL 실패·모델 실패는 기존 안내와 복구 경로를 따른다. 새 경기에서는 추적·선택·탈락·순위·효과 타임라인과 클릭 대상을 초기화한다. SSE, 로그인, 설정, 광고 시간, 유효한 주문과 정산은 보존한다. 홈은 첫 페이드만 적용하고 무음·블러·로고·입장 기능을 유지한다.
4. AC-2~4. 새 BETTING 시작은 bettingEndsAt에서 기존 60초를 빼서 구한다. serverTimeAt의 경과 시간으로 카메라 정면 복귀와 낙하를 함께 샘플링한다. 레인 중심의 수평 좌표와 회전을 고정하고 경사면에 투영한 모델 최저점을 기준으로 높이 h = h₀ + vt − gt²/2 (g=9.81m/s²)를 계산한다. 접촉의 양의 해에서 수직 속도를 −restitution 배로 바꾸고 작은 반동은 정지 처리한다. 실제 카탈로그 최대 탄성까지 유한 시간에 수렴하도록 초기 높이와 정지 임계값을 검증한다. 이름표는 현재 pose에 붙인다. 입장 이벤트는 경기 중계에 넣지 않는다.
5. 대기 배치와 서버의 hull 기반 배치가 다르므로 출발 전 replay 첫 pose가 준비되면 남은 카운트다운 안에서 위치·회전을 보간해 출발 시 일치시킨다. 로딩 중 기존 대기 프레임을 유지한다. 첫 자세가 출발 150ms 전까지 준비되지 않으면 무대는 계속 렌더링하고 중계 자료 지연을 안내한다. 남은 시간에 대기 레이서와 이름표를 함께 감추고 준비 즉시 현재 서버 샘플 위치에서 다시 드러낸다. 출발 뒤 대기 자세에서 주행 자세로 한 프레임에 건너뛰거나 누락 시간을 뒤늦게 재생하지 않는다. 복귀는 현재 시각으로 바로 합류한다. 동작 줄이기에서는 낙하와 카메라 이동을 생략하고 첫 pose 준비 시 미리 정렬한다. 중복 스냅샷이나 설정 변경으로 연출이 재시작되지 않게 한다.

## 파일 구조

- 아래 화면 파일은 src/features/arena-playback/ 기준이다. 서버의 race-simulation, race-lifecycle, 리플레이 포맷은 읽기 전용이다.
- T01. racer-cache.ts, scene.ts, src/entities/racer/model.ts 및 기존 공개 카탈로그를 확인한다. 캐시 소유권과 취소를 구현하고 tests/race-arena-cache.test.ts에 경합 사례를 둔다.
- T02. arena.tsx, arena-stage.tsx, landing-broadcast.tsx, scene.ts, stadium.ts, spectators.ts, renderer.ts와 필요한 화면 스타일에서 수명과 전환을 분리한다. tests/race-arena-transition.test.ts에 전환 계약을 둔다. 홈과 경기장 요구사항 및 중계 설명을 갱신한다.
- T03. entrance.ts, camera.ts, scene.ts, playback.ts와 양쪽 호출부에서 낙하와 출발을 연결한다. tests/race-arena-entrance.test.ts로 운동 계약을 보호하고 양쪽 화면에서 최종 비교한다. 실제 접촉 규칙과 공개 동작을 문서에 반영한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](decisions.md)에서 페이지 단위 자원 수명과 서버 시각 기반의 독립 입장 물리를 결정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 홈과 경기장의 전환 및 경주 독립 입장을 PRD와 공개 관전 구조에 반영한다. 설치·실행·배포 설정과 진입 문서에는 관련 불일치가 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

기존 모션 설정·디자인 규칙을 사용한다. 정책·보안·데이터·배포·관측 계약과 다른 상위 문서에는 변경할 사항이 없다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 두 화면의 정상 전환, 짧은 편성 대기, 취소, 중도 입장, 복귀와 장애 복구.
- **전제조건**: 정상 경로는 첫 무대가 표시되고 유효한 중계 시계와 모델을 사용할 수 있다.
- **성공 후 보장**: AC-1~5의 동일 무대, 실제 명단과 시계, 착지, 첫 출발 자세 일치 및 자원 회수.
- **중요한 실패 후 보장**: AC-6에 따라 원인과 재시도를 표시하고 오래된 결과를 최신 경기로 오인시키지 않는다.
- **의도적으로 지원하지 않는 사례**: 페이지 이동 간 WebGL 공유, 입장으로 경기 결과 변경, 계정별 좌석 통합, 아나운서 대본 동기화.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| T01 AC-5 | ADD | 단위 | 중복 파싱, 실패 캐시 고착, 늦은 해제 | 가짜 로더 요청·파싱·해제 횟수, 실패 후 성공 |
| T02 AC-1~4·6 | ADD | 통합 | 느린 과거 명단 덮어쓰기, 재마운트와 혼합 상태 | 순서를 뒤집은 두 경기 fixture의 명단과 관찰된 교체·해제 순서 |
| T03 AC-2~4 | ADD | 단위 | 관통, 시간 역행, 재낙하, 출발 점프 | 손계산한 자유낙하 시간과 반동 높이 비 e², 경사 평면과 실제 첫 replay pose |
| 전 범위 AC-1~6 | NONE | 비테스트 | 브라우저에서만 보이는 깜빡임과 누수 | 아래 임시 Chrome 실측과 녹화로 확인 |

### 의도적으로 제외하는 테스트

- React 내부 호출 순서, GPU 픽셀 완전 일치, Rapier 자체의 정확도를 중복 검사하지 않는다. 명시한 세 파일 외 영구 벤치마크나 추가 테스트를 만들지 않는다.

### 검증 실행

- **구현 중**: T01 변경 전 기준선을 먼저 고정한다. 각 작업에서 pnpm exec tsx --test tests/race-arena-해당이름.test.ts를 실행한다. 이름은 순서대로 cache, transition, entrance다.
- **태스크 완료 전**: 매번 pnpm lint 및 pnpm typecheck. T01은 12종, 병렬 요청, 늦은 응답·취소·재시도, T02는 두 경로의 단계 전환과 장애, T03은 8~10명과 전 트랙·탄성 양끝·동작 줄이기·출발 직전과 직후를 확인한다.
- **Feature 완료 전**: pnpm test:race, pnpm test:racers, pnpm build와 아래 비교를 수행한다. 로컬 이벤트 fixture만 사용하고 운영 쓰기는 하지 않는다.
- **수동/UI 검증**: 두 화면에서 실제 GLB와 유효한 로컬 리플레이를 사용한다. 결과·취소 각 15초, WAITING 단기·장기, LOCKED, 늦은 모델·낡은 응답·오류 후 재시도, WebGL 불가, 연결 단절·배포 동결·복귀를 재현한다. 비로그인과 로컬 로그인에서 한 구독, 관중·전광판·설정 유지, 개인 정보 제거, 정면·빈 피드, 베팅 즉시 가능과 마감, 소리·효과 중복 없음, 홈 CTA·무음·블러·로고, 중간 합류와 동작 줄이기를 점검한다.
- **전체 테스트 필요 여부**: No — 공개 중계와 모델 경로의 기존 전체 race·racers 스위트와 빌드를 사용한다. 변경하지 않는 DB·관리자·인증 전용 통합 스위트는 제외한다.

#### 검수 반영 판정 기준

- T01에서 비출전자 GLB만 응답 보류하고 현재 출전자 전원의 유효한 첫 프레임과 준비 안내 종료를 확인한 뒤 보류를 해제한다. 최초 진입 시 두 화면 모두 다른 모델 응답을 기다리면 실패다.
- T03 entrance 테스트에서 고정 replay의 출발 직전 극한과 출발 시각 위치·회전은 첫 샘플 대비 거리 1mm, 상대 회전각 0.1° 이내로 일치해야 한다. 다음 프레임은 해당 경과 시각의 리플레이 값과 대조한다. 지연 응답은 출발 50ms 전과 500ms 후로 주입한다. 화면 녹화에서 무대 유지, 대기 모델과 이름표가 사라진 뒤 현재 시점에 함께 복귀, 잘못된 위치 사이의 단일 프레임 점프 없음, 지연 안내 해제를 확인한다.
- 같은 서버 fixture에 입장을 켜거나 생략해 공개 출발 pose, 순위·기록, 탈락·충돌 ID와 시각을 원본과 각각 대조한다. 낙하 중 중계 이벤트 0건, 경기 중 이벤트 순서와 건수 동일, 입장으로 생성된 서버 변경 요청 0건을 확인한다.

#### 성능 비교 절차

9053d7acd1c6825cbe38b5ccbf6800a690cef40b와 최종 작업 트리에서 pnpm install --frozen-lockfile, pnpm build, pnpm start --hostname 127.0.0.1 --port 3478 순으로 실행한다. 동일 장비와 Chrome 버전·GPU·DPR 1, 1280×800과 390×844, /arena와 / 각각 독립 컨텍스트에서 같은 임시 Playwright 스크립트로 로컬 현재 조회·SSE 및 재생 응답을 고정한다. 시작 명령과 스크립트·fixture 생성법, 환경과 해시는 ADR에 남긴다. 다른 탭과 CPU·망 제한 없이 첫 진입은 빈 캐시, 이후 캐시 허용이다. 조합별 첫 진입 3회, 별도 연속 세션에서 12종을 순환하는 8·10명 일반/좁은 트랙 교대 2회 워밍업 뒤 10회 측정한다. 준비된 RESULT 말미부터 BETTING 3초까지 동일 시각표로 재생한다. 실제 15초 유지 검사는 별도 수행한다.

MutationObserver와 RAF 영상, WebGL 컨텍스트·renderer 생성 계측, 로더 및 renderer.info 임시 계측으로 수신부터 유효 명단 첫 프레임까지 ms, 최초 표시 ms, 준비 표시 ms, 빈 프레임 수, 렌더러 생성·동일 GLB 요청·파싱 횟수, 프레임 간격 ms와 동일 명단 복귀 후 textures/geometries, 사용 JS heap MiB를 수집한다. 전환마다 AC 목표 네 항목은 0, 유효 장면 시간 중앙값은 단축, 첫 표시 중앙값과 프레임 간격 p95는 기준 대비 10% 초과 악화 시 원인 조사 후 재검증한다. 워밍업 이후 같은 명단에서 GPU 객체 수가 반복 증가하면 실패로 본다. heap은 GC 영향을 별도 기록한다. 조합별 표본·중앙값·범위·p95와 전후 차이 및 (전−후)/전×100을 기록한다. 기준 0은 절대차만 사용한다. 비계측 영상으로 계측 영향도 확인한다. 측정 불가·환경 차이는 미검증으로 구분한다. 메인 에이전트가 artifacts/performance/에 민감 정보 없는 원시 표본과 재현 자료를 보존하고 D001에 연결한다. 운영 관측 1회와 로컬 수치를 섞지 않는다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
