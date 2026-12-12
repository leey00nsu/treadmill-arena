# Implementation Plan: 블랙 아케이드 픽셀 디자인 시스템

## 개요

- **기능 ID**: 261212051146GKY6E5
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-12
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261212051146GKY6E5-pixel-design-system/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested — DB 보존 단계별 비교와 전환 전 원본 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 16d031f0d014d5f68d336b898239f16126c030964896d1dd5afbd5c473505b3f
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 7308eca7c3a98a37c8c6ad5a51142861a015fcd8dfbee740b7b2410b88085d20
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 화면 | Next.js App Router, React, strict TS, Tailwind | 기존 개발 라우트와 FSD 준수 |
| UI | 기존 shadcn/ui, Radix, 8bitcn/ui 소스 맞춤 | 내장 포커스 동작을 유지하면서 계단 프레임과 입체 상태 구현 |
| 글자·아이콘 | Galmuri 2.40.4 WOFF2, Pixelarticons SVG | 런타임 외부 요청 없이 정수 격자 유지 |
| 효과 | CSS 애니메이션, Web Audio, 순수 시간 함수 | 시간 보정과 무음·중단·동작 줄이기 독립 제어 |

## 아키텍처

### 01 · 효과와 예시 진입점

- /dev/design은 서버에서 development가 아니면 notFound(). 클라이언트 예시는 로컬 상태만 사용한다. 실제 인증, 베팅, SSE, DB, 저장소 호출이 없다. 공유 모듈은 화면이 전달하는 이벤트 ID, 라운드, 확정 출발 시각과 보정 시계, 위치, 이름, 보상과 콤보만 사용한다.
- 예약 전 대기, 남은 3초 이내 ceil(잔여 ms / 1000), 출발 경계 GO, 이미 진행 중이면 과거 효과 생략. 매번 현재 시각으로 재계산한다. 취소·교체·숨김·해제 시 예약, 음원, 입자를 정리하고 복귀 시 지난 신호를 재생하지 않는다. 동일 라운드의 이벤트 키를 중복 제거하고 라운드 변경 때 초기화한다.
- 픽셀 파편과 KO는 위치별로 제한하고 동시 탈락은 이름별 표시와 공통 흔들림 한 번으로 묶는다. 장면만 흔들며 오버레이는 입력을 통과시킨다. 우승 트로피와 폭죽, 전달된 양수 보상 카운트업, 동일 대상·문구의 응원 콤보 갱신과 마지막 갱신 2.5초 후 만료를 구현한다.
- 소리는 초기 무음, 직접 켠 후에만 AudioContext를 열고 짧은 사각파 출발음과 우승 멜로디를 합성한다. 미지원·거부 시 무음 유지 및 안내. 동작 감소는 OS 설정과 예시 토글을 반영한다. 01에서는 독립 효과와 최소 예시 제어를 만들고 02~03에서 최종 스타일을 통합한다.

### 02 · 공용 자산과 테마

- 적용 범위를 픽셀 루트와 해당 대화상자 포털로 제한한다. 기존 globals.css 기본값과 인증 UI를 보존한다. 보고서의 7색을 출발값으로 면·프레임·글자·선택·포커스·경고·성공·그림자·모션을 의미별로 정의한다. 무늬·광택은 단차로 표현한다. 본문 대비 4.5대 1 이상, 색 외 상태 단서와 대체 글꼴을 제공한다.
- 공식 배포본과 라이선스를 확인해 필요한 폰트와 아이콘만 저장한다. 사용한 버전·출처·수정 사항·고지 의무를 기록한다. 깃발과 2단 워드마크, 왕관·트로피·코인 등은 로컬 그래픽으로 준비한다. 필요한 추가 장식은 이미지 생성 도구로 제작하고 가변 문구와 분리한다. 시안 원본을 서비스 화면에 깔지 않는다.

### 03 · 실제 조합과 검수

- 8bitcn 원본과 기존 shadcn 동작을 검토해 필요한 요소만 맞춤 적용한다. 전역 초기화와 기존 컴포넌트 덮어쓰기를 피한다. 기본·누름·선택·포커스·비활성·진행·오류를 구현한다. 헤더·포인트·패널·탭·버튼·배지·프롭 카드·스탯 바·대화상자를 예시 명단과 순위 행, 기록 표, 보상 예시로 조합한다.
- 시안 비교 기준은 [준비](artifacts/refs/1.jpg) 카드 행, [베팅](artifacts/refs/2.jpg) 스탯과 버튼, [도감](artifacts/refs/3.jpg) 카드·탭, [랭킹](artifacts/refs/4.jpg) 순위, [기록](artifacts/refs/5.jpg) 표, [프로필](artifacts/refs/6.jpg) 계정, [보상](artifacts/refs/7.jpg) 코인, [설정](artifacts/refs/8.jpg) 상태, [결과](artifacts/refs/9.jpg) 우승, [랜딩](artifacts/refs/10.jpg) 로고, [경기장](artifacts/refs/11.jpg) 헤더·프레임이다. 전체 페이지와 3D 모델·필터는 제외한다.

### 04 · 레이서 명칭 전환 (D002)

- 사용자 노출 문구·접근성 이름·도메인 타입과 FSD 폴더, 시드·검사 및 파일을 racer 계열로 전환한다. 프레임워크 props와 고정 ID, 과거 이력은 제외한다. 기존 검사·시드 명령은 새 명령으로 연결한다. 도감 계약은 /racers, 정적 자료는 /racers/base로 옮기고 Next rewrite로 /props/base 요청을 같은 파일에 연결한다. 신규 도감 화면은 만들지 않는다.
- 웹·실행기를 멈춘 상태에서 Drizzle 신규 마이그레이션으로 테이블, FK 열과 관련 제약·인덱스 이름을 바꾼다. SQL과 메타데이터를 함께 검토한다. 기존 스키마 파일은 불변이다. 기존 시드 행과 출전 스냅샷의 자체 정적 경로만 갱신한다. 외부 URL, ID와 참조, 시드, 시각, 전적을 보존한다. prepared_result의 propIds와 rankings/eliminations/falls 내부 propId는 키만 옮기고 배열 순서를 보존한다. 실패하면 트랜잭션 롤백 후 원인을 고치고 재실행한다. 운영 데이터에는 실행하지 않는다.
- 업무 로직은 racerId·winnerRacerId·racerIds만 사용한다. 공개 HTTP와 SSE는 같은 변환으로 기존 키도 전과 같은 단계에만 노출한다. 낙하 JSON은 새·기존 소비자 모두 읽을 수 있게 내보내고 이전 자료는 읽기 경계에서 정규화한다. 충돌한 키는 거부한다. v1 바이너리 포맷과 워커 물리 계산은 유지한다.

## 파일 구조

- src/app/dev/design/ — 개발 전용 page.tsx, 클라이언트 예시와 화면 배치
- src/shared/ui/pixel/ — 요소, 범위 지정 CSS, 효과와 시간·음향 모듈. shared는 app이나 도메인을 참조하지 않는다.
- public/pixel/ — 폰트·아이콘·공용 이미지와 라이선스 고지
- tests/pixel-effects.test.ts — 시간과 이벤트 처리 회귀 검사
- docs/designs/design-system.md — 의미·사용 원칙·출처와 예시 경로. 실제 값과 API는 코드가 소유한다.

- src/entities/racer/, src/shared/db/, drizzle/, src/shared/replay/, src/features/race-*/, src/app/, src/shared/ui/, scripts/, tests/, public/racers/, next.config.ts, package.json — 도메인 명칭과 호환 경계

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: [D001](./decisions.md)에서 전역 적용 대안, 예시 데이터 격리, 시간·오디오 제어와 포털 영향을 평가했다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD와 공용 개요의 레이서 도메인, 저장소·중계·자료 주소·명령을 갱신한다. 개발 진입 절차와 기존 명령은 유지하며 기존 README 변경은 없다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/prop-catalog-overview.md, docs:prd/race-simulation-overview.md, docs:prd/race-lifecycle-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | ADD | docs:designs/design-system.md | 색·글자·브랜드·상태·동작 규칙과 공용 예시 |

| api-data-contract | UPDATE | docs:prd/race-lifecycle-overview.md | 공개 중계와 저장된 경기 호환 |
| api-data-contract | UPDATE | docs:prd/race-simulation-overview.md | 리플레이 데이터 경계 |
| api-data-contract | UPDATE | docs:prd/prop-catalog-overview.md | 기존 문서 경로를 보존하고 도메인·시드 계약 변경 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 개발 화면에서 예시 선택·상태·효과를 실행하고 소리와 움직임을 제어한다.
- **전제조건**: Node 22, pnpm 10, 로컬 의존성, Chrome. DB와 OAuth 없이 실행한다.
- **성공 후 보장**: 정지와 이탈 후 재생이 남지 않고 실제 계정·경기는 바뀌지 않는다.
- **중요한 실패 후 보장**: 폰트나 소리가 실패해도 정보와 조작을 유지한다.
- **의도적으로 지원하지 않는 사례**: 실시간 데이터 통합, 실제 지급·로그인과 경기장 렌더링.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1~2 | NONE | 수동 UI | 대비 부족, 글꼴 누락 | 실제 렌더링과 폰트 요청, 대비 계산 |
| AC-3~4 | NONE | 수동 통합 | 키보드 이동, 경로 노출 | 브라우저 포커스와 HTTP 응답 |
| AC-5~6 | ADD | 단위 및 수동 | 타이밍·중복·정리 오류 | 고정 시각별 기대값, DOM과 독립 음원 관찰 |
| AC-7 | UPDATE | 기존 검사·브라우저 | 구 용어 노출 | 화면·접근성 이름과 잔존 검색 |
| AC-8 | ADD | 격리 DB 수동 통합 | 누락·관계 파손 | 마이그레이션 전후 독립 SQL |
| AC-9 | UPDATE | 기존 카탈로그·경주 테스트에 호환 사례 추가 | 구형 주소·이벤트 파손 | 이전 바이트와 예상 키 목록 |

### 의도적으로 제외하는 테스트

정적 스냅샷과 프레임워크 내부 검사는 추가하지 않는다. 폰트·시각 충실도와 입력 동작은 실브라우저로 판단한다.

### 검증 실행

- **구현 중**: 01에서 pnpm exec tsx --test tests/pixel-effects.test.ts로 잔여 3000·2000·1000·800·0ms, 취소와 중복, 보상 부재와 +32, 콤보 ×1→×5와 만료를 고정 입력으로 대조한다. pnpm dev에서 실제 버튼으로 각 효과를 재생하고 소리 켜기 전후·중간 음소거, 중복 신호·동시 탈락, 숨김과 복귀, 재시작·이탈 뒤 음원과 타이머를 관찰한다. 동작 감소에서 정적 결과를 확인한다.
- **태스크 완료 전**: 매번 pnpm lint, pnpm typecheck, 위 효과 검사와 해당 단계 브라우저 검사를 실행한다. 02에서는 네트워크와 실제 폰트 사용·차단 시 대체, 긴 이름과 AC-2 문자열, 대비를 검사한다. 03에서는 키보드와 터치, 비활성 중 중복 요청, 모달 포커스 복귀, 오류·빈 상태 및 계정 변경 요청 부재를 확인한다.
- **Feature 완료 전**: 개발 서버 종료 후 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, 위 효과 검사, 문서 감사와 동기화. pnpm start에서 /dev/design과 /dev/race는 404, /는 기존 진입점을 확인한다.
- **수동/UI 검증**: 360·1440px에서 가로 넘침과 정보 손실을 확인한다. 1280px에서 시안별 대응 영역을 나란히 놓고 헤더 높이·버튼 두께·테두리 단차·정보 밀도·글자 크기를 대조한다. 의도한 변경과 수정할 차이를 구분하고 주 에이전트가 대표 캡처 및 판정을 기록한다. 개발 홈 로그인 모달과 /dev/race의 기본 경기 재생도 확인한다.
- **전체 테스트 필요 여부**: Yes — 기존 인증·프롭·경주와 빌드 영향을 확인한다.

### 검수 반영 검사

- 01 단위 및 브라우저에서 예약 전 0회, 남은 3000→2000→1000→0→−100ms는 3·2·1·GO 각 1회, 3000→800→0ms 지연은 3·1·GO만, 출발 후 최초 합류는 0회, 800ms에 취소 후 출발 경과는 GO 0회를 확인한다. DOM과 음원 시작 순서 및 횟수를 별도로 센다.
- 01 브라우저 초기 스크립트에서 AudioContext 부재, 생성 예외와 resume 거부를 각각 주입한다. 무음 유지와 안내, 시각 동작·정지 버튼 유지, 미처리 예외 부재를 확인한다. 정상 실행에서는 음원 시작·종료와 예약 콜백을 관찰해 초기화·이탈 후 4초간 추가 호출 및 활성 음원 0개를 대조한다.
- 03 로그인 전·후 예시 헤더, 5칸 스탯의 최소·중간·최대 채움과 읽기 표현, 테마·에셋·상태별 동작과 경로를 디자인 지침과 행별로 대조한다.

### 04 검증

- 기존 pnpm test:props 및 pnpm test:racers, pnpm test:race와 위 전체 검사를 실행한다. 고정 구형 낙하 JSON, 신형과 충돌 입력, 바이너리 순서, 중계 기존·신규 키 동등성과 결과 전 비공개를 검증한다. Chrome 360·1440px에서 도감, 내 레이서, 상세·오류·선택 및 개발 프리뷰를 확인한다. git grep으로 이전 명칭을 분류한다. 정적 GLB와 썸네일의 두 주소에 GET 후 바이트를 비교한다.
- 주 에이전트가 PostgreSQL 17 임시 DB 두 개에서 신규 설치와 기존 0003까지의 설치를 나눠 검증한다. 기존 코드로 시드·확정·진행 중 경기를 만들고 전후 ID, FK, 순위, 결과 JSON, 출전 수와 승수, 정적 경로, 제약과 적용 이력을 직접 대조한다. 이름 충돌을 유도해 오류 후 부분 변경이 없음을 확인하고 충돌 해소 뒤 재시도한다. db:migrate와 db:seed:racers 반복 및 db:seed:props 별칭 후 기존 경기 확정과 다음 편성을 검증한다. 실제 DB 설정은 사용하지 않는다.

- 전환 전, 마이그레이션 직후, 재적용 및 각 시드 실행 후에 독립 SQL로 세 테이블을 전체 행 단위로 ID 정렬해 비교한다. 행 수·ID·외래 키·전적·결과와 진행 시각은 불변이며 DB 이름과 명시된 결과 키, 내부 정적 URL 접두사만 변경을 허용한다.
- 전환 이전 모든 모델·썸네일 SHA-256을 기록하고 두 URL의 GET 응답을 각각 원본과 비교한다. 구 코드로 만든 고정 Gzip을 구·신 디코더로 읽어 키 표현만 맞춘 뒤 ID 순서·종료 틱과 모든 프레임의 위치·회전 수치를 대조한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
