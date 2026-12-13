# Implementation Plan: prop-gallery

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261211113243JYSXL6
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261211113243JYSXL6-prop-gallery/decisions.md
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: approve — 요구사항 및 검증 범위 충족
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 127b337ff70e9df6186c957095f8bd2e2270ab9c04fb77b050f48bf7991618a9
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 02b5782c0b9440441f0f67e86a6d0490ce7af3211c7f342a624a55cd1c974580
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 조회 | Next.js App Router 서버 컴포넌트, PostgreSQL·Drizzle | 기존 조회 한 번으로 최근 기록과 누적값을 함께 읽고 개인 API와 분리 |
| UI | TypeScript, CSS Modules, Galmuri, PixelSelect·픽셀 패널·shadcn Dialog | 기존 키보드 조작과 블랙 픽셀 테마 유지 |
| 모델 | Three.js GLTFLoader, 기존 GLB·PNG | 로컬 선택 모델만 표시하고 경기 물리나 SSE 연결 없이 회전 |

## 아키텍처

### 01 공개 데이터와 정렬 (AC-1·4·5)

- 서버에서 getBaseRacerCatalog를 그대로 호출한다. creatorId가 없고 READY인 데이터와 FINISHED 최근 최대 5건, 누적 전적을 재사용한다. 경기나 시드 테이블, 기존 카탈로그 반환형과 물리·정산을 변경하지 않는다.
- 별도 공개 변환 함수가 ID, 한글 이름, 썸네일·GLB URL, 다섯 스탯, 태그, 공개 차수, 통산 출전·우승·승률과 최근 순위만 명시적으로 복사한다. colliderData, priorityQueue, 내부 경기 ID·계정 정보는 전달하지 않는다. 기존 URL과 구형 정적 에셋 경로 호환을 유지한다.
- 서버 전용 ID→공개 차수 목록으로 기본 12종을 1차로 고정한다. 시드의 실제 ID 집합과 일치하는지 검사한다. 새 정식 레이서는 공개 차수를 할당하고, 등록 정보가 빠진 추가 READY 행은 숨기지 않고 차수 0으로 뒤에 둔다. 가짜 등록 시각과 스키마 변경을 피한다.
- 불변 정렬 함수는 승률 원값 내림차순(null은 0 뒤), 우승 횟수 내림차순, 공개 차수 내림차순을 지원한다. 동률은 한국어 이름 오름차순, 다시 같으면 ID 오름차순이다. 화면에서만 백분율 소수 첫째 자리까지 표시한다. 미출전은 기록 없음, 무승은 0%다.

### 02 화면과 미리보기 (AC-1~5)

- 요청 시 서버에서 DB 연결을 만들고 종료를 보장한다. 정적 빌드 시 접속하지 않는다. 공개 데이터는 요청 단위로 읽고 빈 명단과 조회 실패 안내·재시도를 구분한다. 페이지에 머무는 동안 같은 스냅샷에서 선택·정렬·상세를 처리하고 새 요청 시 갱신한다. SSE·실시간 재정렬·지갑·베팅·구제·출석 호출을 추가하지 않는다.
- 앱에서 기존 ArenaHeader와 계정·설정 컴포넌트를 조합한다. 홈 → 경기장 → 레이서 링크와 현재 위치를 공유한다. 좁은 폭은 로고·간격을 줄이거나 메뉴를 별도 줄에 배치한다. 홈의 세션 실패 시 게스트 처리, 설정 쿠키와 OS 동작 줄이기, 로그인·로그아웃 계약을 재사용한다. 기존 두 화면의 의미 있는 제목과 로그인 복귀 경로를 보존한다.
- [시안](./artifacts/change-report.html)과 기존 디자인 시스템을 따른다. 카드는 이미지·이름·승률과 선택 표시를 제공한다. 승률순 첫 항목으로 초기화하고 ID로 선택을 유지한다. 정렬은 PixelSelect로 처리한다. 능력치는 경기장과 같은 순서와 기준값(1.6, 1, 1, 100, 100)으로 5배한 비율을 반올림하고 0~5로 제한한다. 수치와 접근 가능한 설명도 제공한다.
- 데스크톱에서는 4열을 기준으로 왼쪽 그리드와 우측 비교 패널을 두고 카드 조작은 패널만 바꾼다. 모바일은 2열 카드에서 바로 모달을 연다. 패널 표시와 이벤트는 같은 반응형 기준을 쓴다. 상세 버튼 또는 카드가 연 모달에서 다섯 스탯, 태그, 총 출전·우승·승률과 최신 순위를 확인한다. 내부 스크롤, 포커스 가두기와 Esc·닫기 복귀, 화면 전환 중 트리거 소멸 시 선택 카드 복귀를 처리한다.
- 활성 미리보기 하나에서만 Three.js를 동적 로드한다. 바운딩 박스에 맞춘 카메라와 조명, 픽셀풍 저해상도 렌더로 회전한다. 모달 뒤 패널과 모바일 목록은 썸네일만 쓴다. 이미지 설명과 대체 이름을 제공하고 WebGL·모델 실패 시 썸네일 및 텍스트를 유지한다. 동작 줄이기에서는 고정 자세로 그린다. 선택 교체·닫기·이탈 시 요청을 취소하고 세대별로 늦은 응답을 폐기한다. RAF·관찰자·메시·재질·텍스처·렌더러와 잔여 캔버스를 정리한다.

## 파일 구조

- 01 · src/entities/racer/ 아래 서버 공개 변환·차수와 클라이언트 안전 정렬 모듈을 분리한다. tests/racer-catalog.test.ts에 계약 사례를 보강한다.
- 02 · src/app/racers/에서 서버 진입점과 화면을 조합한다. src/features/racer-gallery/는 카드·비교 패널·상세·3D와 스타일을 맡는다. 다른 Feature 슬라이스를 직접 참조하지 않는다. src/features/arena-playback/arena-header.tsx 및 arena.module.css에서 공통 메뉴와 화면 제목 처리를 확장한다. 재사용하는 도메인 없는 UI만 src/shared/ui/pixel/에 둔다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: D001에서 등록 시각이 없는 기본 레이서의 안정적인 정렬과 공개 데이터 경계를 기록한다. 별도 DB 마이그레이션은 도입하지 않는다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 도감 제공 상태, 헤더와 상세 진입 방식을 맞추고 카탈로그 문서에 공개 필드와 차수 규칙을 남긴다. 새 서비스·DB 변경·설치 단계는 없고 기존 README에서 도감과 충돌하는 안내를 찾지 못했다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/prop-catalog-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 3개 메뉴와 폭별 배치, 도감 선택·상세·대체 상태를 설명하고 개발 견본과 구분한다. |
| security-privacy | UPDATE | docs:prd/authentication-overview.md | 공개 도감에서 세션 표시와 지갑·중계 비호출 경계를 기록한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 게스트·로그인 사용자가 레이서 조회, 정렬, 비교와 상세 열기를 할 수 있다.
- **전제조건**: 기본 카탈로그와 확정 기록을 읽을 수 있다. OAuth와 WebGL은 목록의 필수 조건이 아니다.
- **성공 후 보장**: 같은 선택과 확정 기록을 유지하며 관전 연결, 포인트, 경기 결과에 영향을 주지 않는다.
- **중요한 실패 후 보장**: 빈 목록·조회 실패·모델 실패를 구별하고 비밀이나 서버 오류 세부 정보 없이 탐색을 유지한다.
- **의도적으로 지원하지 않는 사례**: 제작 필터, 후원, 직접 베팅, 실시간 중계, 임의 모델 업로드.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1·4 | UPDATE | 단위 | 비공개 필드 전송, 시드 순서 의존, 반올림 후 동률 | tests/racer-catalog.test.ts에서 허용 키와 12종 ID, 손으로 정한 기대 순서, 0과 null, 서로 다른 공개 차수를 비교 |
| AC-5 | NONE | 기존 단위 + 격리 DB 수동 | 미확정 순위·취소 포함, 5건 초과 | 기존 racer-career 검사와 직접 삽입한 확정·취소 경기의 기대 순위 대조 |
| AC-1~5 | NONE | 실제 브라우저 수동 | 메뉴·패널 불일치, GLB 응답 역전, 초점 손실 | DOM 위치, 네트워크 기록, 선택 모델과 확정 순위, 조작 전후 잔액 비교 |

### 의도적으로 제외하는 테스트

- 정렬 외에 기존 경력 테스트를 복제하지 않는다. 브라우저 검사는 임시 스크립트로 수행한다. 픽셀별 스냅샷, 프레임워크 단위 검사, 새 패키지와 영구 E2E 환경은 추가하지 않는다.

### 검증 실행

- **구현 중**: Node 22와 pnpm 10에서 pnpm install --frozen-lockfile 후 각 태스크에 pnpm lint, pnpm typecheck, pnpm test:props, git diff --check, npx lee-spec-kit docs-audit --json --enforce를 실행한다. 새 테스트는 기존 test:props가 실행하는 파일에서만 추가한다.
- **태스크 완료 전**: 01은 1/3과 333/1000처럼 표시가 같아도 실제 비율이 다른 사례, 동률·0승·미출전, 다음 차수와 같은 차수의 정렬을 확인한다. 격리 PG17에서 pnpm db:migrate, pnpm db:seed:racers를 실행한다. 빈 DB와 시드 후 12종, 0·3·6건의 FINISHED 출전과 진행·취소를 포함한 정합한 임시 데이터로 SQL 결과와 공개 값을 대조한다. 시드를 재실행해 차수가 유지되는지 확인한다. 02는 pnpm build, pnpm test:auth, pnpm test:race와 아래 브라우저 검사를 추가한다.
- **Feature 완료 전**: DB와 개발 서버에 의존하지 않는 환경에서 pnpm lint, pnpm typecheck, pnpm build, pnpm test:auth, pnpm test:props, pnpm test:race, pnpm test:wallet, pnpm test:betting을 설정 순서대로 local verify로 확인한다.
- **수동/UI 검증**: 격리 DB와 로컬 별도 포트에서 Chrome 1440×900·390×844·320×640으로 홈·경기장·도감 이동, 게스트 및 테스트 세션, 설정·계정, 3종 정렬 후 선택 유지, 키보드·터치·닫기·초점 복귀를 확인한다. 네트워크에서 도감의 SSE·지갑·베팅 호출 0건과 계정 잔액·원장 불변을 대조한다. GLB 지연 중 다른 카드 선택, 404, WebGL 차단, 두 동작 줄이기 설정, 반복 개폐 후 캔버스 수, DB 중지·복구와 빈 목록을 검사한다. 증거는 decisions.md와 필요한 캡처만 artifacts/에 남긴다.
- **전체 테스트 필요 여부**: Yes — 공용 헤더와 인증, 레이서 카탈로그를 공유한다.

## 관련 문서

- [Spec](./spec.md) · [Decisions](./decisions.md) · [Tasks](./tasks.md)
