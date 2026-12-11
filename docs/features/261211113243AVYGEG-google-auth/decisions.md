# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: google-auth 결정 (2026-12-11)`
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

## SC-01: ADMIN_EMAILS에서 제거된 관리자의 기존 세션 처리

- **Status**: RESOLVED
- **Question**: 변경된 `ADMIN_EMAILS`가 적용된 뒤, 목록에서 제거된 관리자의 기존 Google 로그인 세션을 어떻게 처리할까요?
- **Options**: ① 첫 관리자 요청부터 권한을 회수하고 사용자는 일반 유저로 로그인 상태를 유지한다. ② 첫 관리자 요청부터 권한을 회수하고 해당 사용자의 기존 로그인 세션도 종료한다.
- **Recommendation**: ① 권한을 신속하게 회수하면서 관전·일반 참여에는 로그인 중단이 없다. ②는 해당 사용자의 기존 기기 로그인도 다시 확인해야 할 운영 정책에 적합하다.
- **Answer**: 2026-12-11 사용자가 1번을 선택했다. 관리자 권한만 회수하고 일반 로그인은 유지한다.
- **Decision**: 변경된 허용 목록이 적용되면 첫 관리자 요청부터 서버가 일반 유저 권한을 적용한다. 기존 세션은 계속 사용할 수 있고, 해당 사용자의 `/admin` 요청은 404다.
- **Spec Refs**: US-3, FR-2, AC-2

[As-Is / To-Be 화면 스케치](./artifacts/change-report.html)

---

## 공식 문서에서 확인한 사항

- Google 계정의 고유 식별자는 `sub`이고 `email_verified`는 이메일 검증 여부를 나타낸다. 이 Feature는 계정 연결과 관리자 허용 목록 판정에 이 두 정보를 각각 사용한다. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- Better Auth는 Google provider와 서버 세션 조회를 제공한다. [Google 인증](https://www.better-auth.com/docs/authentication/google) · [세션 관리](https://www.better-auth.com/docs/concepts/session-management)

## D001: Google 계정과 DB 세션 연결 (2026-12-11)

- **Context**: Google 전용 인증을 기존 Next.js와 PostgreSQL에 연결해야 한다. Google 이메일은 이후 변경될 수 있다.
- **Decision**: Better Auth Google provider와 Drizzle Adapter로 Google 고유 식별자(`sub`)에 연결된 계정과 DB 세션을 유지한다. 이메일로 다른 provider 계정을 자동 연결하는 동작은 비활성화한다.
- **Rationale**: 계정 연결에 안정적인 식별자를 사용하고, 서버에서 조회 가능한 세션을 권한 검사에 사용한다.
- **Trace**: 공식 Google·Better Auth 자료에서 provider 계정 식별과 세션 조회를 확인했다. Better Auth 1.7.30 기준 인증 테이블과 격리 DB에서의 롤백·재실행, Google 승인 시작 요청의 콜백·state·PKCE를 확인했다. 환경에 실계정 OAuth 자격증명이 없어 토큰 교환·실계정 로그인 완료는 미검증이다.
- **Evidence**: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) · [Better Auth 세션](https://www.better-auth.com/docs/concepts/session-management) · [마이그레이션·로그아웃 실행 기록](./tasks.md#테스트-실행-기록)

## D002: 현재 허용 목록으로 관리자 권한 확인 (2026-12-11)

- **Context**: SC-01에서 구성을 바꾼 뒤 기존 관리자의 권한을 회수하고 일반 로그인은 유지하기로 했다.
- **Decision**: 가입·로그인 시 역할을 서버에서 동기화하고, 관리자 요청마다 DB 세션과 검증된 이메일의 현재 허용 목록을 함께 확인한다.
- **Rationale**: 기존 세션과 역할 기록을 유지한 상황에서도 관리 권한만 바로 제한할 수 있다.
- **Trace**: Better Auth 1.7.30의 Google 사용자 정보 검증과 사용자 INSERT·UPDATE 훅을 연결해 가입과 재로그인에서 현재 이메일·검증 상태·역할을 함께 저장한다. 같은 DB 세션·쿠키·서명 설정으로 관리자 200에서 허용 목록만 변경했을 때 첫 요청의 404, 후속 관리자 쓰기 거부·일반 세션 유지를 확인했다.
- **Evidence**: [SC-01](#sc-01-admin_emails에서-제거된-관리자의-기존-세션-처리) · [Verification Contract](./plan.md#verification-contract) · [역할·권한 실행 기록](./tasks.md#테스트-실행-기록)

## Plan 독립 검수 1차

- **검수자** · 읽기 전용 Codex `gpt-6.2-sol`, model inherit · reasoning high · onUnavailable inherit, 세션 `b689f485-227f-4150-a550-ccabb7b1cc87`, dispatch `ctx_df91ad546be5`.
- **결정** · `changes_requested`.
- **검수 대상** · Spec `ab8701b86a27b9b972f7a70e578d27a6c579e1a46b14316ef663419140c09c97`, Plan `0dc33e4edb0b390f95f35d786fad5dc80391f8e64b1766f31eb35640ba761864`.
- **확인한 항목** · PRD 변경 없음과 인증 개요 추가가 승인 범위에 맞는다. 공개·보호·관리자 경계와 기존 lint·typecheck·build 및 추가 인증 검사를 검토했다.
- **수정할 항목** · 동일 세션의 첫 관리자 HTTP 요청, 역할 동기화·`sub`의 DB/API 근거, 로그아웃 후 쿠키 재사용 거부, 비밀번호 경로 세션 미발급, 취소·설정 누락·역할 위조, 실패 마이그레이션 복구, 인증 개요의 태스크 `Docs` 연결.
- **검수 명령과 근거** · `nl -ba`, `git show HEAD:<path>`, `git ls-files`, `git diff --check`, 설치된 lee-spec-kit 0.9.25 `buildPlanReviewTarget`의 `node -e` 해시 계산. 스펙·계획 해시가 일치했다. 검수는 문서·코드 관찰이었다.
- **반영 이력** · 동일 세션의 HTTP 접근과 부작용, 실패·회복·보고 기준을 구체화했다. 인증 개요는 UI·운영 안내 태스크의 `Docs`에서 연결한다. 변경 후 Plan 해시는 `a901f4d65074a484e44f31a14e158acbbea50ef4b16330ae3c301f6727b0a912`다. 설정된 한도에 따라 1차 지적 반영 후 추가 독립 검수 없이 진행한다.

## Feature 독립 검수 반영

- DB 세션 삭제가 성공하면 쿠키를 만료시키고 성공을 반환한다. 실패하면 고정 503과 함께 쿠키를 유지해 재시도할 수 있다. 승인 코드 콜백에서 Google 정보를 갱신하도록 직접 ID 토큰 로그인을 비활성화했다.
- 격리 PostgreSQL 실패 주입과 실제 앱 HTTP 요청으로 세션 삭제 실패·재시도, 이전 쿠키 거부, 외부 origin 로그아웃 거부 및 중복 로그아웃을 확인했다. 직접 ID 토큰 요청은 세션을 만들지 않았으며 Google 승인 시작은 정상 동작했다. [리뷰와 반영 근거](./artifacts/review-trace.json) · [테스트 실행 기록](./tasks.md#테스트-실행-기록)
- 루트 `README.md` 50~56행의 웹 실행 안내는 기존 공개 화면을 설명하며 새 인증 개발 안내 링크가 없다. 인증 구성과 검증은 별도 [인증 개요](../../prd/authentication-overview.md)에 남겼다. 기존 README는 사용자의 편집 요청이 있을 때 갱신한다.
