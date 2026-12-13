# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: prop-gallery 결정 (2026-12-11)`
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

## Spec 결정 확인

[도감 화면 비교](./artifacts/change-report.html)

## SC-01: 도감에서 레이서 비교와 상세 열기

- **Status**: RESOLVED
- **Question**: 데스크톱에서 카드를 누르면 오른쪽 미리보기를 갱신할까, 상세 모달을 바로 열까?
- **Options**: 시안처럼 목록과 선택 패널을 함께 두고 상세 버튼으로 모달을 열면 비교가 편하다. 카드에서 바로 모달을 열면 한 번 덜 누른다. 모바일은 카드에서 바로 모달을 연다.
- **Recommendation**: 데스크톱에는 오른쪽 패널과 상세 모달, 모바일에는 바로 열리는 모달을 제공한다.
- **Answer**: 사용자는 시안처럼 데스크톱에서 오른쪽 3D 미리보기와 스탯을 갱신하고 상세 버튼으로 전적 모달을 여는 방식을 선택했다. 모바일에서는 바로 모달을 연다.
- **Decision**: 데스크톱은 목록을 유지해 여러 레이서를 비교하고 모바일은 카드 한 번으로 같은 상세 정보를 제공한다.
- **Spec Refs**: FR-2, FR-4, AC-2, AC-3, AC-5

## SC-02: 최신순의 기준

- **Status**: RESOLVED
- **Question**: 등록 시각이 없는 기본 레이서의 최신순을 어떻게 정할까?
- **Options**: 공개 차수로 정렬하면 기존 12종을 같은 시점으로 취급한다. 최근 출전순은 경기마다 바뀐다. 최신순을 빼면 승률·우승순만 남는다.
- **Recommendation**: 최신순은 공개 차수 내림차순, 같은 차수는 이름순으로 정한다. 기존 레이서에 가짜 등록일을 부여하지 않는다.
- **Answer**: 사용자는 새로 공개된 레이서를 먼저 표시하고 같은 시기에 나온 기본 12종을 가나다순으로 정렬하도록 선택했다.
- **Decision**: 최신순은 공개 차수 내림차순과 같은 차수 내 한국어 이름 오름차순으로 정의한다. 기존 12종은 첫 공개 차수로 묶는다. 시드 실행 시각과 경기 기록은 공개 차수에 영향을 주지 않는다.
- **Spec Refs**: FR-3, AC-4

## D001: 공개 차수와 도감 데이터 경계 (2026-12-13)

- **Context**: SC-02에 따라 초기 12종은 동시에 공개됐다. racers에는 등록 시각이 없다.
- **Constraints**: 재시드·경기 참여로 최신순이 달라지지 않아야 한다. 공개 페이지에는 콜라이더와 내부 필드가 필요 없다.
- **Options**: DB 열과 마이그레이션 추가, 최근 출전 시각 사용, 기본 모델 ID별 공개 차수 관리.
- **Decision**: 서버에서 ID별 공개 차수를 결합하고 공개 필드만 추린다. 클라이언트는 같은 데이터로 정렬한다.
- **Rationale**: 현재 서버가 이미 통산 전적과 최근 확정 기록을 함께 읽는다. 공개 차수는 출시 단위의 정적 정보이고 최근 출전은 공개와 무관하다.
- **Trace**: 구현 전 기본 목록의 12종 고정 검사와 DB 스키마, 기존 조회의 반환 필드를 확인했다. 서버 공개 변환에서 콜라이더·경기 ID를 제거하고 초기 차수를 1로 고정했다. 정렬 대상 복사와 0승·미출전 분리, 한국어 이름 및 ID 동률 처리와 재시드 전후 값 일치를 확인했다.
- **Evidence**: [검증 기록](./tasks.md#테스트-실행-기록), [회귀 테스트](../../../tests/racer-catalog.test.ts), [기본 목록](../../../src/entities/racer/base-racers.ts), [카탈로그](../../../src/entities/racer/catalog.server.ts), [스키마](../../../src/shared/db/schema.ts)
- **Consequences**: 신규 기본 레이서를 추가할 때 ID와 차수 목록도 검증한다.

## 스펙 승인

사용자가 A로 SC-01·02와 AC-1~5 및 화면 비교안을 승인했다.

## Plan Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Beauvoir · 01a26d95-2a6c-7541-b7d1-8de0f1dd1192 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: approve
- **Reviewed Spec Hash**: 127b337ff70e9df6186c957095f8bd2e2270ab9c04fb77b050f48bf7991618a9
- **Reviewed Plan Hash**: 02b5782c0b9440441f0f67e86a6d0490ce7af3211c7f342a624a55cd1c974580
- **Evidence**: 두 해시가 일치했다. 읽기 전용 검수에서 FR-1~4와 AC-1~5, 정렬·공개 필드 테스트, 격리 DB의 기대 순위, GLB 지연·404·WebGL 실패와 DB 복구, 전체 회귀 범위 및 D001 문서 영향을 대조했다. 차단 사항은 없다.
- **권고**: AC-1 수동 검사에서는 별도의 관전 연결을 고정하고 새 탭에 도감을 직접 열기 전후 관전 수도 대조한다.

## 공개 데이터 검증

- PG 17.12 격리 DB에서 마이그레이션, 기본 12종 등록, 확정 0·3·6건에 최근 0·3·5건 반환, 진행·취소 제외 및 재시드 불변을 확인했다. test:props 20건과 린트·타입·문서 감사·diff 검사를 통과했다.

## 도감 화면 검증

- [데스크톱 1440×900](./artifacts/desktop-gallery.png), [모바일 390×844](./artifacts/mobile-gallery.png), [320×640 상세](./artifacts/narrow-cola.png)에서 공용 메뉴·정렬·선택 유지·키보드와 터치·초점 복귀를 검증했다. 기존 모델 로딩과 썸네일 윤곽 처리를 entities/racer로 옮겨 경기장과 공유한다.
- Chrome과 격리 PostgreSQL 17에서 게스트와 테스트 세션을 사용했다. 실제 Google OAuth 완료는 제외했다. 관전 1명에서 별도 도감 탭을 열어도 1명이고 대조용 관전 연결 추가·해제 시 1→2→1이었다. 도감 SSE·베팅·지갑 요청은 0건이다. 테스트 계정 잔액 71P, 원장 21건과 내용 해시가 같았다.
- 12종 GLB와 응답 지연 중 선택 변경, WebGL 손실·미지원·404 대체, 설정·OS 동작 줄이기와 반복 개폐 7회 후 캔버스 1개를 확인했다. 빈 목록과 DB 중지 오류를 구분하고 재가동 후 재시도로 12종을 복구했다. 임시 경기의 수박 2전 1승과 최근 2·1위가 도감과 같았다.
- 동일 소스 격리 사본에서 빌드, lint, typecheck, 자동 테스트 196건, diff와 문서 감사 통과. 직접 사용자 확인과 병합은 워크플로우의 별도 승인 단계를 따른다.

## Feature Review Round 1/1

- **Reviewer**: Codex Curie · 01a26da3-1aca-76c1-ae1d-df6704336370 · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: edb78517217ace4baef55fe99ee73444b50abc46
- **Reviewed Tree**: c887221329a9420c49c8e8c40051ee371bf99124
- **Evidence**: 9e20db95e2b772f35a8ff825bd6a622c6d5e5a3d부터 검수했다. 공개 데이터·정렬·전적·표시·대체 처리·공용 문서와 ADR을 대조하고 20건과 diff 검사를 통과했다. AC-1에서 도감 PublicAccount가 변경 없이 arena-session을 전송해 다른 탭의 베팅 요청 중단과 지갑 재조회를 일으키는 문제를 훅 모의 실행으로 확인했다. 실제 로그인·로그아웃 전파를 유지하면서 도감 진입 시 전송을 막아야 한다.

### 검수 후 수정 및 재검증

- 홈에서만 계정 표시를 갱신하라는 신호를 전송한다. 도감은 다른 창의 신호를 수신하되, 마운트만으로 신호를 보내지 않는다. 기존 경기장 포커스·가시성 처리는 유지했다.
- 격리 PostgreSQL과 테스트 세션을 사용해 Chrome 두 창을 모두 보이는 상태로 두고 경기장의 콜라 캔 1P 베팅 POST를 보류했다. 도감을 열었을 때 arena-session 전송은 0건이고 접수 불명 안내도 없었다. 경기장 GET 1건은 관찰됐다. 보류 해제 후 POST 1건이 HTTP 200으로 끝났다. 도감 로그아웃 후 경기장도 게스트로 바뀌었고 홈에서 다른 테스트 세션을 인식한 뒤 계정 메뉴도 복귀했다. 실제 Google OAuth는 실행하지 않았다.
- 수정 후 lint, typecheck, build와 전체 테스트 196건 통과. 도감 브라우저 회귀 검사에서 지갑·베팅 데이터와 관전자 수가 유지됐고 별도 SSE 연결 대조군은 1 → 2 → 1로 바뀌었다.
- 독립 검수는 1/1회로 종료했다. 위 수정은 원 검수 대상 이후의 변경으로, 직접 재검증했으며 독립 재검수는 받지 않았다.
