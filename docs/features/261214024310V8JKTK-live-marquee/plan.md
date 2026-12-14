# Implementation Plan: live-marquee

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261214024310V8JKTK
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-14
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261214024310V8JKTK-live-marquee/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — 검증 보완 완료
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 3281a3c311eea3f839961ef7f4b2c53a6c69e991bfd14328c92f67ba282a77b5
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 6c08f189c307ef649080b21fa341ed12efb5943619a7671a840c0ee4f2da1777
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 주문과 시간 | PostgreSQL 17, Drizzle, Node 22 상시 워커 | 서버 시각과 원장 트랜잭션 공유 |
| 문구 검토 | 서버 전용 fetch, OpenAI Responses API, 기본 gpt-6-luna | 실제 신청에만 제한된 구조화 판정 |
| 서비스 | Next App Router, TypeScript strict, 기존 지갑·인증·업적 | 계정 전환 및 중복 처리 규칙 유지 |
| 표시 | 기존 SSE, Three.js 캔버스 텍스처, 픽셀 UI | 경기장 연결과 정면 간판 재사용 |

## 아키텍처

### 01 주문 저장과 송출 시계

주문에 계정·재시도 키·접수 순서·표시할 닉네임/칭호/문구 스냅샷·상태·시각을 저장한다. 승인된 독립 주문은 같은 문구여도 별개다. 서버 접수 순서는 검토 완료 뒤 주문 확정 순서다. 주문별 차감·환급 원장 키를 분리한다. 전광판 단일 상태 행을 먼저 잠그고 DB 현재 시각으로 만료를 반영한 뒤 계정·원장을 갱신한다. 동일 요청 재전송은 같은 결과, 다른 내용은 충돌이다. 금액·권한·상태·잔액을 서버가 확인한다. 주문/취소·원장·다음 순번을 한 트랜잭션에 묶고 실패하면 전부 원복한다. 정수 한계 초과 환급은 오버플로 없이 원복한다. 시작 시각을 포함하고 종료 시각은 제외한다.

race:run의 별도 취소 가능한 작업이 약 1초마다 진행을 저장한다. 경주나 관전 연결에 의존하지 않는다. 웹과 워커가 같은 진행 함수를 호출하고 여러 워커는 잠금으로 직렬화한다. 마지막 정상 진행과 활성 구간 잔여 시간을 DB에 보존한다. 정상 진행에서는 직전 종료 경계부터 다음 주문을 이어 누적 지연을 없앤다. 전체 송출 장애는 워커의 정상 갱신이 끊긴 경우로 판정한다. 짧은 지연과 구별할 임계치(3초) 초과 시 마지막 정상 저장 이후 공백을 소비하지 않는다. 웹 요청만으로 멈춘 워커의 시계를 살리지 않는다. 정상 종료 때 마지막 시간을 저장한다. 비정상 종료 시 마지막 저장 주기 내 오차를 검증하고 시각 역행과 중복 실행을 방지한다. 개인 이탈과 시점 변경은 멈춤 조건이 아니다. 완료 주문별 고유 업적 활동을 같은 트랜잭션으로 기록하고 기존 업적 처리기로 10회 칭호를 지급한다. 취소·미완료는 제외한다.

검토 이력과 승인 캐시, 동시 검토 점유에 필요한 스키마도 첫 마이그레이션에서 확정한다. 계정·시각 인덱스, 계정과 문구 지문·모델·정책별 유일성, 시간 제한 있는 처리 중 상태, 외부 호출 집계와 캐시 만료를 분리한다. 거절 원문은 저장하지 않는다.

### 02 서버 검토와 신청 API

공개 상태와 예상 대기, 내 주문 목록·재조회, 구매·취소를 분리한다. 기존 points.ts와 인증·계정 scope 검사를 따른다. 개인 조회는 소유권을 확인하고 페이지 단위로 반환한다. 공개 상태에는 현재 표시 정보·서버 기준 시각·남은 구간·상태 버전과 집계만 담는다. 잔액과 대기 명단은 공개하지 않는다.

로그인 → 요청 형식·동일 주문 조회 → 잔액·공백 포함 1~20자(문자소)와 FR-4 선검사 → 유효 승인 결과 → 계정 단위 잠금으로 중복 검토 합치기 및 직전 60초 3회·서울 날짜 10회 동시 확인 → 실제 호출 직전 횟수 확보 → DB 잠금 해제 후 외부 검토 → 명시적 승인 뒤 계정·가격·잔액·표시 정보 재확인과 주문 확정 순서다. 동일 주문의 검토 중 재전송은 재조회, 별도 주문은 승인 캐시 재사용 후 각각 결제한다. 동시 처리 중에는 재확인 가능 상태를 반환하고 만료된 점유자는 뒤늦은 결과를 적용하지 못한다. 미확정 결제는 같은 키로 확인한다. 외부 장애 뒤 새 신청은 명시적 사용자 조작을 요구한다. 분·일 한도가 동시에 걸리면 둘 다 풀리는 때를 안내한다. 전체 차단은 없다.

OPENAI_API_KEY와 OPENAI_MODEL은 서버 런타임에서만 읽는다. 키 부재 시 검토 전 미접수하며 빌드·다른 기능과 분리한다. 입력은 명령과 분리한 문구만 전송한다. 도구 없이 store:false, 제한된 응답 길이와 시간 제한, 자동 재시도 없이 허용 여부와 사유를 엄격히 파싱한다. 거절·불완전·판정 실패·429·시간 초과 시 무차감·미예약이다. 로그에는 비밀·문구·원본 응답 없이 횟수와 범주만 남긴다. 승인 캐시는 24시간 고정, 정책·모델·계정·표시 문구가 모두 같을 때만 재사용한다.

### 03 상점과 실시간 전광판

/shop에서 기존 탭과 계정 흐름을 유지하며 문구·글자 수·외부 전송 안내·공개 미리보기·잔액·예상 순번을 보여준다. 명시적 구매와 주문별 취소 확인, 내 주문 페이지 이동, 결과별 복구·갱신 및 계정 변경 시 이전 응답 폐기를 구현한다. 포인트 원장에 광고 구매·환급을 표시한다. 경기장에는 기존 SSE에 독립 이벤트를 추가한다. 초기·재연결 상태, 광고 전환·중단·복구를 전달하고 구간 종료는 서버 시각에 맞춘다. 변경 없는 매초 잔여 시간 송신은 하지 않는다. 늦은 이벤트는 버리고 화면 재진입 시 동기화한다. 광고 읽기 실패가 경기 SSE를 중단하지 않아야 한다. 05에서 기본 문구와 광고에 동일한 전광판을 사용한다. 20자와 긴 닉네임·칭호를 모바일에서도 확인한다. 홈은 기존 배경 정책을 유지한다.

### 04 경기장 응원과 전광판 광고 탭

arena-playback/roster.tsx의 PixelTabs를 활용한다. 모바일은 베팅·응원·전광판 광고·내역을 한 줄에 두고 데스크톱은 우측 베팅·내역과 독립된 하단 탭을 쓴다. 상점과 같은 live-marquee/MarqueeShop을 공유한다. 업적 조건 카드는 상점에서만 렌더링한다. 기존 계정 세션과 지갑 갱신 경로를 사용한다. 탭 전환 중 응원 상태와 문구·미확정 주문을 보존하고 계정 교체 시 개인정보를 비운다. 숨긴 패널은 포커스와 불필요한 조회에서 제외한다. 경기 단계 전환과 광고 신청은 독립적이다. DB와 호출 정책은 유지한다. 검토 제한 응답에 기존 retryAtMs와 함께 서버 기준 시각 및 일일 제한 여부를 제공해 자정 직전의 분당 제한과 구분한다. AC-15 문구로 통일하고 상시 정책 문단은 제거한다. 제한 시에만 남은 시간을 갱신하고 만료·계정 교체·다른 신청 결과에서 오래된 안내를 지운다. 기존 승인 재사용을 막지 않는다.

### 05 기본 간판과 문구 검토

src/features/arena-playback/stadium.ts의 작은 도트 간판 생성·복원 분기를 제거한다. 1280×240 전광판을 초기화부터 유지하고 기본 문구는 가운데 한 줄로 그린다. 카메라에 따른 크기 계산을 두 상태에 공통 적용한다. arena.tsx의 대기·취소와 기본 문자열도 공유한다. 실제 광고가 없는 상태는 데이터상 null로 유지한다.

src/shared/marquee-input.ts와 src/features/live-marquee/moderation.server.ts에서 반복·자모 우회 추정 규칙과 출력 사유를 제거한다. 명시적 연락처만 구분하고 반려 사유를 FR-4와 맞춘다. 공용 텍스트 검사, 서버 판정 정책, 엄격한 응답 스키마와 클라이언트 표시를 함께 갱신한다. 정책 지문 변경으로 이전 승인 재사용을 분리한다. 결제·호출 제한과 이미 구매한 주문은 유지한다. PRD·디자인·송출 문서도 동기화한다.

### 06 전광판 광고 시작음

- AC-18의 송출 단위는 기존 주문의 최초 startedAt이다. 순차 송출로 시작 시각이 구별되고 일시 중단에도 보존된다. 문구가 같아도 다음 주문을 구별하고 대기열 변경으로 revision이 증가해도 반복하지 않는다. 기존 서버 조회에서 시작 시각만 읽어 공개 marquee SSE에 선택 필드 startedAtMs를 추가한다. 주문·사용자 ID는 내보내지 않는다. 이전 형식과 잘못된 시각은 화면을 유지하고 소리만 생략한다. DB 변경이나 추가 폴링은 없다.
- MarqueeBoard 인스턴스가 연결별 첫 유효 프레임(빈 간판 포함)을 무음 기준으로 삼는다. clear 시 연결 기준과 미소비 신호를 비우고 기존 최신성 검사를 유지한다. 이후 새 시작 시각의 활성 광고만 한 번 표시 신호를 만든다. 중단·공백·교체 시 이전 신호를 폐기하고, 숨김·연결 복구·늦은 재생을 막도록 수신 및 렌더 시 가시성을 검사한다. 정상 연결에서 표시가 지연되어도 유효한 새 광고면 첫 표시와 함께 재생한다. 만료·유예 프레임은 제외한다. 화면을 그릴 때 신호를 한 번 소비한 뒤 기존 sound로 전달한다. 프레임 조회와 소리 소비를 분리한다. 편성 대기·취소 간판과 3D 화면은 동일한 소비 상태를 공유한다.
- 경기장 전용 C2 MP3는 기존 EffectAudio의 effects 경로에만 연결한다. 전체 무음·효과음 0·컨텍스트 정지·미로딩이면 즉시 버리고 재시도하지 않는다. 기존 아나운서 감쇠를 유지한다. 별도 타이머·설정·외부 생성 요청은 없다. 로드 실패는 해당 클립만 건너뛴다.

## 파일 구조

- 06: src/entities/marquee/timeline.ts, src/shared/marquee.ts, src/features/race-lifecycle/stream.ts 및 송출 조회 연결부, src/features/arena-playback/{controller,marquee-board,scene}.ts 및 arena.tsx, src/shared/ui/pixel/effect-audio.ts, public/pixel/audio/marquee-c2.mp3. 원본은 외장 임시 비교 폴더 marquee-sdd/sfxlab/web/raw/C2.mp3이며 SC-13 해시와 대조한다.


- 01 src/shared/db/schema.ts, drizzle/0012_*.sql 및 meta, src/entities/{marquee,wallet,achievements,collection}, src/features/race-lifecycle/main.ts와 별도 송출 처리, 공용 공개 타입, 필요 시 package.json의 테스트 스크립트.
- 02 src/app/api/marquee/**, src/features/live-marquee/** 서버 모듈, src/entities/marquee/** 검토 저장소, src/shared/** 입력 계약, .env.example. 실제 환경 파일은 변경하지 않는다.
- 03 src/features/collection/shop.tsx 및 관련 UI·스타일, src/features/arena-playback/{events,stadium,scene}와 연결 모듈, src/features/race-lifecycle/{stream,current.server} 및 공개 상태, src/app/shop·api/races, 지갑 표시 모듈. 각 작업은 아래 명시된 테스트와 연결 문서만 수정한다.

- 04 src/features/{arena-playback,live-marquee,collection}의 탭, 양식, 잔액 갱신과 스타일, src/entities/marquee/review.server.ts, src/app/api/marquee 및 검토 응답 전달 경로. 429에서 retryAtMs를 유지하고 서버 시각과 일일 제한 종료 시각을 명시한다. 새 검토 전까지 제한을 추측하지 않는다. 서버 시각 기준으로 일일 제한 종료와 최종 재시도 가능 시각을 독립적으로 비교한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001·D002](decisions.md)에서 송출 시계와 결제 원자성, 외부 판정과 계정별 비용 제한의 경계를 정한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 지정 문구·50P·60초·대기 1건·미공개 업적을 대체하고 경기 흐름 문서에 독립 워커와 API·이벤트를 기술한다. 서버 선택 설정은 환경 예시에 둔다. README의 기존 설치와 DB 시작 절차는 동일하고 필수 단계 추가나 확인된 설명 충돌은 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/race-lifecycle-overview.md, project:.env.example

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 경기장 하단 탭·화면별 조건 카드·신청 안내와 간판 가독성 및 효과음 채널 |
| api-data-contract | UPDATE | docs:prd/race-lifecycle-overview.md | 공개 상태와 사적 주문 응답, 검토 한도와 429 시각 필드 및 복구, 공개 송출 시작 시각 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-1~18, FR-1~5 전체. 30P·30초 독립 주문, 중단 복구와 완료 보상, 판정·캐시·호출 제한.
- **전제조건**: Node 22와 pnpm 10, PostgreSQL 17, 마이그레이션과 상시 워커. 신규 외부 검토에만 유효한 키가 필요하다.
- **성공 후 보장**: 주문·차감 각 1건, 시작 전 취소만 환급 1건, 완료 10회 보상 1회, 공개 간판과 내 상태 일치. 재생 가능한 경기장에서 새 광고마다 C2 1회.
- **중요한 실패 후 보장**: 미승인 공개·예약·자동 결제 없음. 재전송·동시성·중단에도 중복 차감·환급·보상 없음. C2 로딩·디코딩 실패에도 광고 문구·유료 노출 시간·다른 효과음 유지.
- **의도적으로 지원하지 않는 사례**: 광고 경매, 사용자 임의 위치 변경, 외부 광고 링크, 시작 후 부분 환급, 서비스 전체 호출 상한.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| 01 AC-2~8 | ADD | DB·단위 | 순번 유실, 이중 지급, 장애 시간 소진 | tests/marquee-db.test.ts 및 tests/marquee-clock.test.ts. 실제 원장·주문 행과 고정 시각으로 29·30·90P, 세 번 구매, 동시 재전송, 취소와 시작 경합, 취소 순번 4→3과 100→70초, 원장 실패 주입 후 원복, 12초 후 정지와 재시작 후 18초, 두 워커, 9·10·11회 단일 지급을 대조 |
| 01 AC-6~8 | UPDATE | 통합 | 기존 업적·상점·지갑 회귀 | tests/{achievements,achievements-db,achievement-*,collection,collection-db,wallet,wallet-db}.test.ts 중 관련 파일. 공개 112종·미출시 2종, 재시작과 장착 유지, 기존 취득·원장 보존 |
| 02 AC-1·2·7~13 | ADD | 단위·DB·API | 검토 우회·과금·권한 오류 | tests/marquee-{moderation,api,review-db}.test.ts. 전송 본문과 호출 수, DB 행을 대조. 20·21자·공백·이모지, 허용 12종과 차단 각 범주, 모델 오류·지연·비정상 응답·거절, 비로그인·타인·29P·가격 변경, 재시도·중복·캐시 만료와 계정 격리, 분 3/4·일 10/11·KST 자정·동시 요청·미접수 무차감과 민감 정보 제외 |
| 03 AC-1~13 | ADD | 단위·통합 | 순번·장면·계정 응답 역전 | tests/race-marquee.test.ts 및 tests/marquee-shop.test.ts. 최초 상태·재접속·이전 이벤트·종료 경계, 긴 텍스트, 기본 간판 복원, 구매와 취소 결과·실패별 화면 상태를 고정 입력과 대조 |
| 03 AC-3~5 | UPDATE | 통합 | 광고 장애로 기존 중계 중단 | tests/race-*.test.ts 중 기존 스트림·이벤트·경기장 검사. 홈과 경기 전환, 광고 조회 오류 시 기존 경기 전달 유지 |
| 04 AC-14·15 | UPDATE | 단위·수동 | 탭 이동 중 주문 중복·잔액 불일치 | tests/marquee-api.test.ts, tests/marquee-shop.test.ts, tests/marquee-review-db.test.ts에서 분당·일일 사유와 자정 전후 중첩·해제 및 승인 재사용을 확인한다. 메인 담당자가 DB 검사를 실행한다. 기존 tests/race-*.test.ts, tests/marquee-shop.test.ts 및 Chrome에서 실측한다. |
| 05 AC-3·16 | UPDATE | 렌더링·수동 | 광고 전후 크기 변경·이전 간판 잔존 | tests/race-marquee.test.ts에서 초기·활성·종료·중단 전환 시 텍스트·위치·크기를 비교한다. 담당자가 Chrome 320·390·1440px에서 실제 간판, 편성 대기·취소를 확인한다. |
| 05 AC-9·12·17 | UPDATE | 단위·API | 오타·반복·이름 오탐과 잘못된 거절 사유 | tests/marquee-{moderation,api,shop,review-db}.test.ts에서 허용 12종과 기호·숫자, 명백한 반려 46~50의 길이와 사유, 모의 판정, 입력 단계 거절은 호출·한도 소비 0회, 모의 외부 판정 거절은 호출·한도 소비 1회이며 모두 무차감·미예약임을 확인한다. 원문 초과 시 검토 호출 0회. 모의 검증과 실제 모델 정확도는 구분한다. |
| 06 AC-18 | UPDATE | 단위·통합 | 재접속 중복음·동일 문구 누락·효과음 무시 | tests/race-marquee.test.ts에서 공개 시작 시각과 비공개 ID 제외, 빈 간판→A→동일 문구 B의 소비 횟수 0→1→2 및 재접속·일시중지·누락 필드·숨김·만료·반복 조회 0회 추가 및 정상 연결의 첫 표시가 999·1000·1001ms 지연된 경우 각각 1회를 검사한다. tests/race-audio-mixer.test.ts에서 경기장만 C2 원본을 effects로 보내고 무음·0·로딩 실패·홈은 재생하지 않는지 버퍼와 출력 연결로 검증한다. C2 출력이 연결된 effects 게인의 25%→75% 설정 반영과 나머지 채널 불변을 검사한다. |

- 01 고정 시각 2999·3000·3001ms의 갱신 경계, 워커 중단 중 웹 요청 반복으로 남은 시간이 줄지 않음, 중단된 송출 건 취소 거절과 대기 건 취소·환급 1건을 직접 원장과 대조한다.
- 02 독립 DB 연결과 새 서비스 인스턴스로 다중 서버와 재시작 후 한도 유지, 분·일 제한 중 더 늦은 재시도 시각, 재사용해도 24시간 경계에서 승인 만료, 늦은 점유자 응답 무효를 확인한다. 독립적으로 작성한 허용·차단 기대표와 실제 발송할 정책·게임 문맥 및 문구를 대조한다. 모의 응답의 분기 검사와 실제 모델의 정확도는 구분한다.

- 04 AC-14: BETTING에서 응원 전송이 불가능해도 광고 신청 성공. RACING 생존 대상 직접 선택 후 탭 왕복 시 같은 레이서 유지. 입력과 탭 왕복만으로 신청 POST 및 검토 호출 0회. 주문 응답을 지연하고 탭 왕복 뒤 POST·주문·원장·검토 각 1건으로 대조한다. 승인된 같은 문구 재사용은 추가 외부 호출 0회다.
- 04 AC-15: 두 화면의 평상시 한도·24시간 문단 부재를 확인한다. 한국 시각 23:59:59에 일일 종료 자정, 분당 종료 00:00:02.001이면 자정 전에는 오늘 불가, 자정에는 3초, 00:00:02에는 1초, 00:00:02.001에는 안내 없음과 자동 신청 0회다. 분당 제한만 자정을 넘으면 처음부터 초로 표시한다.

- 05 AC-16: 중계 시각 0·만료 직전·만료·재접속에서 광고가 없는 프레임은 정확히 Treadmill Arena 한 줄, 활성은 칭호·이름과 원문이다. 동일한 카메라에서 간판 위치·배율·텍스처 해상도를 비교한다. 홈은 기존 공개 범위를 유지하며 기본 문구를 확인한다. 격리 Chrome에서 중계 재생과 대기·취소, 기본 상태의 검토·주문·원장 0건을 확인한다. tests/marquee-db.test.ts의 9회 완료 직후 기본 상태에서 추가 시계 진행과 반복 조회 전후 잔액·진행도 9회 유지와 방송국 사장 미지급을 대조한다. 담당자가 해당 격리 DB 테스트를 실행한다.
- 05 AC-17: 예시별 기대표를 고정하고 실제 전송할 지침과 응답 사유를 비교한다. 반복과 자모가 단독 이유인 반려 코드는 제거한다. 46·49·50 원문은 길이로 거절하며 짧은 대체 예시로 의미별 안내를 검증한다. 47·48은 각각 연락처와 메신저 공유로 구별한다. 20자 이내 오타·반복·이름 사례는 원문 그대로 유지한다. 승인 캐시는 새 지문에서 분리하되 기존 주문은 유지한다. 모의 판정은 실제 모델 판정으로 보고하지 않는다.

### 의도적으로 제외하는 테스트

- 실제 유료 GPT 요청과 실사용 DB·OAuth 사용은 제외한다. 대체 응답으로 호출 계약을 검사하며 실제 모델의 판정 정확도는 미검증으로 명시한다. 픽셀 스냅샷 고정 비교는 제외한다.

### 검증 실행

- **구현 중**: 01 pnpm db:generate, pnpm build:race, pnpm test:wallet, pnpm exec tsx --conditions=react-server --test tests/marquee-clock.test.ts tests/achievement-*.test.ts. 임시 PostgreSQL 17에서 0011→0012 및 재적용, 실패 유도 후 부분 변경·적용 이력 없음과 재시도 성공 확인. pnpm test:achievements:db, pnpm test:collection:db, pnpm test:wallet:db. 02·03 pnpm exec tsx --conditions=react-server --test tests/marquee-*.test.ts 중 해당 비DB 테스트를 파일명으로 지정한다. 03 pnpm test:race. DB 테스트는 담당자가 테스트마다 별도 loopback achievements_test_<hex>와 일치하는 DATABASE_URL·ACHIEVEMENTS_TEST_DATABASE_URL로 pnpm db:migrate 후 pnpm exec tsx --conditions=react-server --test tests/marquee-db.test.ts 또는 tests/marquee-review-db.test.ts를 실행한다. 테스트가 격리를 확인한다.
- **태스크 완료 전**: 각 작업자 pnpm typecheck, 변경 TS·TSX pnpm exec eslint, git diff --check, 위 집중 검사. 임시 DB·마이그레이션 실행과 브라우저는 메인 담당자가 별도로 수행한다.
- **Feature 완료 전**: 설정된 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting, docs-audit --enforce. 추가 검사는 태스크별 증거에 기록한다.
- **06 확인**: 작업자는 pnpm typecheck, 변경 TS eslint, pnpm test:race, git diff --check 및 원본 SHA-256 대조. 메인 담당자는 격리 Chrome에서 모의 송출 시 실제 C2 버퍼 시작 횟수와 간판 표시, 연속 주문·음소거 후 해제·시점 전환·홈·재접속·편성 대기→3D를 확인한다. 동일한 30초 시각표로 정상과 C2 404·손상 파일을 비교해 문구와 endsAtMs가 같고 29,999ms에 표시, 30,000ms에 대기 없는 간판이 복귀하며 다른 효과음도 동작함을 확인한다.
- **05 확인**: pnpm typecheck, 변경 TS·TSX eslint, pnpm test:race, pnpm exec tsx --conditions=react-server --test tests/marquee-{moderation,api,shop}.test.ts, git diff --check. 메인 담당자가 격리 DB 검토와 Chrome 검증을 수행한다.
- **04 확인**: 담당자가 Chrome 320·390·1440px에서 키보드·터치 전환, 가로 넘침, 관전 지속과 입력 보존, 로그인 전후, 대기 신청·취소 후 잔액과 주문 수, 상점의 조건 카드 유지·경기장 숨김, 두 화면의 AI 안내·제한 메시지 및 장착 칭호 유지를 확인한다. 작업자는 pnpm typecheck, 변경 파일 eslint, pnpm test:race, pnpm exec tsx --conditions=react-server --test tests/marquee-{api,shop}.test.ts, git diff --check를 실행한다.
- **수동/UI 검증**: 메인 담당자가 격리 Chrome 320·390·1440px에서 상점 미리보기·잔액·순번·취소, 비로그인 경기장 기본/활성/복귀, 중간 입장, 광고 2건 연속과 긴 한글을 확인한다. 실제 경로와 검토 대체 입력·합성 시간은 구분한다.
- **전체 테스트 필요 여부**: Yes — 원장, 업적, 상점, 경기장 워커와 SSE 경계가 바뀐다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
