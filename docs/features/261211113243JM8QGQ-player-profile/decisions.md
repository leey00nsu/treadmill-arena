# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: player-profile 결정 (2026-12-11)`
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

[계정 메뉴와 내 프로필 비교](./artifacts/change-report.html)

## SC-01: 닉네임에 어떤 글자를 허용할까?

- **Status**: RESOLVED
- **Question**: 닉네임에 어떤 글자를 허용할까?
- **Options**: 한글 완성형·영문·숫자 2~10자는 짧은 이름표에 적합하다. 밑줄과 한 칸 공백까지 허용하면 표현이 다양해진다. 두 안 모두 운영진 사칭과 금칙어를 제한한다.
- **Recommendation**: 한글 완성형·영문·숫자 2~10자
- **Answer**: 한글 완성형·영문·숫자 2~10자를 선택했다.
- **Decision**: 완성형 한글, 영문 알파벳, 숫자만 조합하고 운영진 사칭과 금칙어를 제한한다.
- **Spec Refs**: FR-4, AC-4

## SC-02: 같은 닉네임을 허용할까?

- **Status**: RESOLVED
- **Question**: 같은 닉네임을 허용할까?
- **Options**: 중복을 막으면 후원자 구분이 쉽다. 중복을 허용하고 별도 번호를 붙이면 원하는 이름을 쓰기 쉽다.
- **Recommendation**: 영문 대소문자를 구분하지 않고 중복 금지
- **Answer**: 영문 대소문자를 같은 이름으로 처리하고 중복을 금지한다.
- **Decision**: 입력한 대소문자는 표시용으로 보존하고 중복 판정에서는 구분하지 않는다. 동시 요청도 하나만 성공한다.
- **Spec Refs**: FR-5, AC-5

## SC-03: 최초 설정 이후 닉네임 변경 주기는?

- **Status**: RESOLVED
- **Question**: 최초 설정 이후 닉네임 변경 주기는?
- **Options**: 7일에 한 번이면 잦은 이름 변경을 줄인다. 24시간마다 한 번이면 오타 수정이 빠르다. 최초 설정과 변경은 무료다.
- **Recommendation**: 최초 설정은 즉시, 이후 7일에 한 번
- **Answer**: 최초 설정 이후 7일에 한 번 무료 변경을 선택했다.
- **Decision**: 기본 별칭은 최초 설정에 포함하지 않는다. 마지막 저장 성공 시각부터 168시간 뒤 무료로 변경할 수 있다.
- **Spec Refs**: FR-6, AC-6

## D001: 공개 별칭과 인증 정보 분리 (2026-12-13)

- **Context**: 현재 계정 메뉴는 Google 정보를 읽고 게임 별칭은 없다.
- **Constraints**: 가입과 기존 전적 유지, 기본값 재접속 안정성, 계정 정보 비공개.
- **Options**: 계정 표시명 재사용, 가입 시 전체 초기화, 별도 프로필의 첫 조회 시 발급.
- **Decision**: 별도 프로필 행과 공개 필드 허용 목록을 사용한다.
- **Rationale**: 가입 절차와 분리하고 사용자 입력으로 기본 별칭을 선점할 수 없게 한다.
- **Trace**:
  - **DOING 시작 시점**: 기존 회원 마이그레이션과 최초 동시 요청의 일관성을 확인한다.
  - **DONE 전 확정 시점**: PG17.12 두 DB에서 동시 첫 조회에도 하나의 별칭만 유지했다. 마이그레이션 실패 후 적용 7건 유지, 재시도 8건, 재적용과 신규 설치 통과. Google 필드·원장·전적 불변 확인.
- **Evidence**: [정책 검사](../../../tests/profile.test.ts) · [격리 DB 검사](../../../tests/profile-db.test.ts) · pnpm test:auth 6건, pnpm test:profile:db 각 3건, lint·typecheck·build 통과.

## D002: 닉네임 경쟁과 변경 시간 (2026-12-13)

- **Context**: 같은 이름의 신청과 한 계정의 다중 요청이 겹칠 수 있다.
- **Constraints**: 영문 대소문자 무시, 원문 표시, 성공 후 168시간, 포인트 불변.
- **Options**: 선조회만 수행하거나 DB 유일성 보장과 계정별 잠금을 결합한다.
- **Decision**: 고유 인덱스와 행 잠금으로 경합을 제어하고 DB 시계 기준으로 판정한다.
- **Rationale**: 별도 연결에서도 단일 성공과 실패자의 재시도를 보장한다.
- **Trace**:
  - **DOING 시작 시점**: 서로 다른 계정과 동일 계정 경쟁을 구분해 실제 DB로 대조한다.
  - **DONE 전 확정 시점**: 동시 이름 경쟁과 즉시 재시도, 한 계정 경합, 대소문자 변경과 원문 검증 통과. 고정 시각으로 168시간 경계, DB에서 167·169시간을 확인했다.
- **Evidence**: [정책 검사](../../../tests/profile.test.ts) · [격리 DB 검사](../../../tests/profile-db.test.ts) · pnpm test:auth 6건, pnpm test:profile:db 각 3건, lint·typecheck·build 통과.

## Plan Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Ohm · 01a26db4-2a39-7f50-9a30-58dd440f59a7 · plan_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Spec Hash**: b2af5bffd2d12c3fb70f620fe404efa1754b4b921337f9ef8543e214b93a1a99
- **Reviewed Plan Hash**: 9ec99ae63ba337c5e4647d4bf5b4ce66dac12b5f119365a07a14951cabd9478a
- **Evidence**: 두 해시 일치 확인. 검수자가 NFC 적용 시 K1 및 분해형 가1 입력이 허용되는 문제를 재현했다. AC-4에 맞춰 원문 검증과 거부 사례를 반영했다. AC-5 동시 신청 실패 후 기존 별칭 유지·즉시 재신청, AC-6 대소문자 변경 제한과 시각 확인도 검증 계약에 추가했다. 검수 한도 1회로 변경된 계획에 독립 재검수는 없으며 실제 검증 결과는 구현 단계에 남긴다.

## D003: 개인 화면 조회와 세션 전환 (2026-12-13)

- **Context**: 전적과 원장이 기존 경기장에 있고 닉네임과 함께 표시해야 한다.
- **Constraints**: 계정 전환 중 이전 응답과 자동 보상 부작용 방지.
- **Options**: 새 집계 API, 경기장 상태 전체 재사용, 기존 조회 API와 독립적인 화면 상태.
- **Decision**: 같은 세션 범위로 기존 GET을 조합하고 두 내역을 별도 탐색한다.
- **Rationale**: 정산 기준을 재구현하지 않고 개인 화면의 상태와 경기장 생명주기를 분리한다.
- **Trace**:
  - **DOING 시작 시점**: 만료·탭 전환과 조회 실패 때 계정별 상태가 보존 또는 제거되는지 관찰한다.
  - **DONE 전 확정 시점**: task 01 e7fa0c1 이후의 프로필과 공용 메뉴를 Chrome에서 확인했다. 합성 A·B 세션으로 홈·경기장·도감에서 진입, 최초 설정 및 중복·입력 오류, 한국 시간 표시, 6승 4패와 60%, 1연패, 기록 없음, 각 11건의 10+1 이동과 탭별 위치, 조회 오류 복구를 확인했다. 6초 지연 중 계정 변경, 뒤로가기, 다른 탭 로그아웃 및 15초 만료 후 이전 내용이 남지 않았다. /me에서 중계나 보상 쓰기는 없었다.
- **Evidence**: [데스크톱](./artifacts/me1440.png) · [320px 편집](./artifacts/edit320.png) · [390px 베팅](./artifacts/bets390.png). 3개 폭에서 가로 넘침 0. 작업자의 확장 연결 실패 후 주 에이전트가 Playwright로 Chrome을 직접 실행했다. 실제 Google OAuth는 미실행. PG17 테스트 데이터의 요약과 내역은 각각 고정했다. 공용 메뉴와 디자인 문서를 갱신했고 기존 테마·토큰과 개발 견본은 유지했다.

## Feature Review Round 1/1

- **Status**: Done
- **Reviewer**: Codex Raman · 01a26dc3-46fd-73b0-8f69-15c92bdb450c · feature_reviewer · model inherit · reasoning high · onUnavailable inherit
- **Decision**: changes_requested
- **Reviewed Head**: 36784b957ddb8bd24ecc756d9d23239216a3ac52
- **Reviewed Tree**: 0914de60f85e2b498272f162b39392735b18f404
- **Evidence**: 6e7de494fd0ee1b22db17cdd095200c8d251f2ee부터 diff와 필수 문서 7개, 캡처 3개, 마이그레이션과 검사 검토. 인증 6건·diff 검사 통과. 로그아웃 중 포커스 갱신 후 개인 정보 잔존과 베팅 10P/원장 20P 표시를 격리 재현했다. 닉네임 저장 직전 세션 삭제 시 쓰기 방지 필요.

### 검수 후 수정 및 확인

- 포커스 재조회가 먼저 끝나도 로그아웃 후 현재 화면을 새로 확인한다. 저장 트랜잭션에서 변경 후 세션 소유자·토큰·만료를 다시 확인하고 공유 잠금을 커밋까지 유지한다. 이미 삭제된 세션은 변경을 롤백한다. 요약 잔액은 표시 중인 원장 응답에서 읽는다. D002·D003의 구현을 이 기준으로 확정했다.
- 첫 수정 시 핸들러 변수명 오류로 DB 검사가 실패해 바로잡았다. 이후 격리 빌드와 lint·typecheck, 전체 203건 통과. 세션을 제거한 상태로 이전 인증 결과를 전달해도 401과 기존 별칭 보존을 확인했다. Chrome에서 응답을 지연시킨 로그아웃 도중 포커스 갱신 완료 후 게스트 전환을 확인했다. 베팅 응답 10P와 원장 1,250P 조건에서 상단은 1,250P였다. 세 폭과 메뉴·탭·계정 변경·세션 만료 검사를 다시 통과했다.
- 검수 1/1 한도에 따라 수정 후 별도 독립 재검수는 없었다. 확인된 지적은 모두 반영했다. 실제 Google 로그인과 운영 DB 적용은 수행하지 않았다.

## 후속 문구 수정

사용자는 닉네임 입력 안내를 ‘완성형 한글·영문·숫자 2~10자 (대소문자 구분)’으로 바꾸고 7일 안내 뒤의 추가 문장 및 ‘순손익’ 레이블을 삭제하도록 요청했다. FR-5의 입력 표기 보존과 중복 판정 구분은 유지한다. 동일한 금액을 표시하는 경기장과 프로필 두 곳을 맞춘다. 계산·저장 규칙은 변경하지 않는다.

- 후속 검증 결과 · lint, typecheck, build, diff 검사 통과. Chrome 합성 데이터로 320·390·1440px의 /me와 /arena에서 +10P·-10P·0P와 정산 대기 금액 생략을 확인했다. 입력 안내는 원문과 일치하며 가로 넘침이 없었다. [편집 화면](./artifacts/edit320.png)과 [베팅 내역](./artifacts/bets390.png)을 갱신했다.
