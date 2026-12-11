# Implementation Plan: Google 인증과 권한

## 개요

- **기능 ID**: 261211113243AVYGEG
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261211113243AVYGEG-google-auth/decisions.md
- **Plan 검수 Decision**: 결정: changes_requested — 동일 세션의 권한 회수와 실패 경로 검증 절차 구체화
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: ab8701b86a27b9b972f7a70e578d27a6c579e1a46b14316ef663419140c09c97
- **Plan 검수 Plan Hash**: 0dc33e4edb0b390f95f35d786fad5dc80391f8e64b1766f31eb35640ba761864

## 기술 스택

| 구분 | 선택 | 적용 범위 |
| --- | --- | --- |
| 서버 인증 | Better Auth 1.7.30, Next.js App Router | Google OAuth, 세션 쿠키, App Router 인증 Route Handler |
| 데이터 | 기존 PostgreSQL 17, Drizzle ORM·Kit, Better Auth Drizzle Adapter | DB 세션과 인증 스키마의 순차 SQL 마이그레이션 |
| UI | 기존 React·Tailwind, shadcn/ui Dialog | 공용 로그인 모달, 로그인 상태, 로그아웃 |
| 자동 검사 | 기존 TypeScript·ESLint·Next 빌드, Node.js 테스트 러너와 `tsx` | 세션의 관리자 권한 재확인과 역할 판정 회귀 |

공식 연동 방법에 따라 인증 Route Handler와 Drizzle Adapter를 사용한다. [Next.js 연동](https://www.better-auth.com/docs/integrations/next) · [Drizzle Adapter](https://www.better-auth.com/docs/adapters/drizzle) · [Google 인증](https://www.better-auth.com/docs/authentication/google)

## 아키텍처

### 인증과 데이터

- 기존 `src/shared/db/schema.ts`에서 인증 스키마를 내보내고 Drizzle Kit가 같은 마이그레이션 경로에 후속 SQL을 생성하게 한다. `auth@1.7.30` CLI의 PostgreSQL Drizzle 생성 결과를 기준으로 `user`, `session`, `account`, `verification` 정의와 제약을 맞춘다. `user.role`에는 `user`와 `admin`만 허용하고 신규 기본값은 `user`다.
- `src/shared/auth`의 서버 진입점에서 기존 PostgreSQL 연결을 재사용하고 Better Auth 인스턴스를 최초 인증 요청에서 초기화한다. `/api/auth/[...all]`은 `GET`·`POST`를 Better Auth로 전달한다. `BETTER_AUTH_URL`은 운영 중인 앱 origin과 맞추고 Google 등록 콜백은 해당 origin의 `/api/auth/callback/google`이다.
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`은 서버 환경에서 읽고 `ADMIN_EMAILS`는 서버의 쉼표 구분 허용 목록으로 읽는다. 비밀 값 없이 빌드와 공개 페이지 조회가 가능해야 하며, 런타임 인증 설정이 빠진 경우 인증 Route Handler는 고정된 오류 메시지로 실패를 알린다.
- Google을 유일한 provider로 사용한다. provider 계정 연결은 Google subject를 기준으로 하며, 기존 사용자를 이메일만으로 자동 연결하는 동작을 비활성화한다. 이메일·비밀번호 인증은 비활성화하고 역할 필드는 클라이언트 입력에서 제외한다. [사용자와 계정](https://www.better-auth.com/docs/concepts/users-accounts) · [DB 설정과 훅](https://www.better-auth.com/docs/concepts/database)

### 권한

- 세션 발급 과정의 서버 훅은 해당 사용자의 검증된 Google 이메일을 읽어 현재 허용 목록과 비교하고 `role`을 동기화한다. Google 재로그인에서 이메일·검증 상태가 달라진 경우 새 provider 값으로 판정한다. 허용 목록과 이메일은 공백 제거와 소문자 변환을 같은 방식으로 처리한다. 미설정 목록은 빈 목록으로 처리한다.
- 공용 서버 권한 검사는 요청 헤더로 인증 서버의 DB 세션을 검증한다. 캐시된 권한이 관리자 접근의 증거로 사용되지 않도록 관리자 판정에서 쿠키 캐시를 우회한다. 관리자 화면과 관리자 쓰기 보호에 같은 검사를 적용하며, 관리자 역할이 기록된 사용자도 검증 이메일이 현재 허용 목록에 있어야 접근할 수 있다. 일반 기능에는 유효한 세션으로 계속 접근한다. [세션 관리](https://www.better-auth.com/docs/concepts/session-management)
- `/admin`의 진입점에 공용 관리자 검사를 적용하고 게스트와 일반 유저의 화면 요청은 `notFound()`로 처리한다. 이번 진입점은 관리자 접근 정책 검증에 쓰이며 대시보드 기능은 후속 Feature 범위다. 공개 페이지와 관전 SSE에 공통 인증 리다이렉트를 추가하지 않는다.

### 로그인 화면

- `src/features/sign-in`의 공용 Dialog와 클라이언트 인증 모듈을 `/`에 연결한다. 로그인 모달에는 Google 버튼을 제공한다. Google 인증 성공·실패 복귀는 앱 내부의 정해진 경로를 사용하고, 실패나 취소 시 재시도할 수 있는 상태를 표시한다.
- 로그인 세션이 있으면 상태를 표시하고 로그아웃을 제공한다. 공용 모달의 키보드 진입·닫기와 포커스 복귀를 검증한다.

## 파일 구조

```text
.env.example
docs/prd/authentication-overview.md
drizzle/
src/
├── app/
│   ├── admin/
│   ├── api/auth/[...all]/
│   └── page.tsx
├── features/sign-in/
└── shared/
    ├── auth/
    └── db/
```

기존 DB 연결, UI 클래스 유틸리티, ESLint·타입 검사·빌드 설정을 재사용한다. 인증 스키마와 Auth 인스턴스는 클라이언트 번들에서 접근할 수 없는 진입점으로 유지한다.

## 구현 순서

| 작업 | 범위 | 완료 근거 |
| --- | --- | --- |
| Auth 서버와 스키마 | 인증 DB 정의·마이그레이션·서버 설정·Route Handler | 빈 개발 DB 마이그레이션 2회, 게스트 세션, Google 로그인 시작 요청, 비밀번호 요청 거부 |
| 권한 판정 | 역할 동기화·공용 권한 검사·관리자 진입점·권한 테스트 | 유저 유형별 요청, 허용 목록 변경 전후 동일 세션, Node.js 자동 검사 |
| 로그인 UI와 인증 설정 안내 | 공용 모달·로그인/로그아웃 표시·OAuth 설정 안내 | 데스크톱·모바일 UI와 키보드, 세션 획득·취소·실패·로그아웃의 사용자 관찰 결과 |

세 번째 작업의 `tasks.md` `Docs`에 `docs:prd/authentication-overview.md`를 연결한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: Google 계정 연결 기준, DB 세션과 역할의 신뢰 경계, 허용 목록 제거 후 동일 세션의 접근 정책이 후속 Feature에 영향을 미친다. [결정 기록](./decisions.md)을 참고한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: ADD
- **Onboarding entrypoint**: ADD
- **Operational/runtime contract**: ADD
- **Reason**: PRD §4에 정의된 인증·권한을 구현한다. 인증 방식, 개발용 Google OAuth 콜백과 비밀 설정, 허용 목록 변경의 적용 시점을 인증 개요에 기록한다.
- **Targets**: docs:prd/authentication-overview.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| security-privacy | ADD | docs:prd/authentication-overview.md | 서버 비밀 주입, Google 계정 연결, 공용 세션·권한 검사와 호출 측 응답 정책을 문서화한다. |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원 동작** · 공개 앱 열기, Google 로그인 시작·완료·취소, 세션 종료, 일반 유저와 관리자 접근 판정, 신규 인증 마이그레이션 적용.
- **전제조건** · Node.js와 의존성 설치. 데이터 스모크에는 격리 PostgreSQL, 실제 Google 로그인에는 앱 origin과 일치하는 등록 콜백과 Google 자격증명이 필요하다.
- **성공 후 보장** · 검증된 계정만 관리자로 지정된다. 허용 목록 제거 후 동일 세션의 첫 관리자 요청은 404이며 일반 동작은 계속 가능하다.
- **실패 후 보장** · 취소·실패 시 게스트가 다시 시도할 수 있고, 보호 요청이 실행되지 않는다. 누락 설정과 실패 메시지에 비밀이나 토큰이 나타나지 않는다. 일반 세션의 인증 상태는 관리자 판정과 독립적으로 유지된다.
- **제외 범위** · Google 외 provider, 이메일·비밀번호 로그인, 개별 도메인의 화면과 베팅·출석·생성·운영 기능.

### 테스트 결정

| 계약 | 결정 | 관찰 경계와 Oracle |
| --- | --- | --- |
| AC-1 / FR-1 | NONE · 브라우저·HTTP 스모크 | 모달과 Google 승인 시작 요청에서 설정한 클라이언트·콜백을 확인한다. 취소·실패 안내에서 재시도가 가능하고 보호된 부작용이나 비밀 응답이 없는지 확인한다. 테스트 세션으로 로그인 상태를 확인한 뒤 로그아웃하고 발급받았던 같은 쿠키를 재전송하면 보호 요청이 거부되는지 본다. 유효한 개발 OAuth 설정에서 실제 Google 계정으로 가입·재로그인할 때 DB의 provider 계정 연결이 같은 `sub`를 유지하고 현재 이메일에 맞는 역할이 발급되는지 별도로 관찰한다. |
| AC-2 / FR-2 | ADD · 인증 정책 회귀 검사, HTTP 스모크 | 고정 fixture의 검증 여부·저장 역할·현재 허용 목록으로 역할 동기화와 권한을 각각 확인한다. 동일 쿠키로 변경 전 `/admin` 200을 확인한다. DB·세션·서명 설정·저장 역할을 유지하며 허용 목록만 바꿔 같은 쿠키의 첫 `/admin` 응답이 정확히 404인지 확인한다. 공용 관리자 검사를 쓰는 검증용 쓰기 동작은 거부되고 부작용이 없으며 일반 보호 동작은 성공한다. |
| AC-3 / FR-3 | ADD · 공용 권한 검사, HTTP 스모크 | 게스트·일반·관리자와 클라이언트에서 `admin` 역할을 위조한 요청을 고정 예상값으로 검증한다. 실제 로컬 앱에서 공개 `/` 200, 게스트·일반 `/admin` 404와 관리자 200을 확인한다. Better Auth 테스트 세션은 격리된 테스트 인스턴스에서 발급하고 Google 실계정 검증과 구분해 기록한다. |
| AC-4 / FR-1 | NONE · PostgreSQL·HTTP 스모크 | 분리된 개발 DB에 마이그레이션을 적용·재실행하고 `psql`로 네 인증 테이블과 적용 이력을 확인한다. 임시 마이그레이션 복사본의 트랜잭션에서 실패를 유발해 인증 테이블이나 적용 이력이 부분 반영되지 않는지 확인한다. 정상 SQL로 복원한 뒤 다시 적용하고 재실행 시 이력이 그대로인지 확인한다. 알려진 테스트 계정에 이메일·비밀번호 요청을 보내 명시적 비활성 오류와 세션 미발급을 확인한다. |

### 검증 실행

- **태스크 완료 전** · Auth 서버 작업은 OAuth 설정이 없는 공개 `/` 200과 인증 라우트의 고정 오류 응답, 격리 DB의 마이그레이션 실패·복구와 재실행을 확인한다. 권한 작업은 역할 위조·동일 쿠키의 첫 관리자 요청·일반 요청을 검증한다. UI 작업은 로그인·취소·실패·로그아웃과 관련 보호 요청을 브라우저 및 API에서 확인한다.
- **Feature 완료 전** · 기존 lint·typecheck·build에 `pnpm test:auth`를 추가해 `workflow.featureChecks`로 등록한다. 이 자동 정책 검사는 외부 OAuth와 DB 없이 실행할 수 있어야 한다. 실제 DB와 앱의 경로·쿠키 검증은 별도 스모크 결과로 남긴다.
- **수동/UI 검증** · 모달의 표시·닫기·포커스 복귀·오류 안내, 데스크톱과 모바일의 화면 흐름을 확인한다. 실계정 검증에 필요한 등록 콜백과 자격증명이 없으면 실제 Google 완료는 미검증 상태로 기록한다.
- **전체 테스트 필요 여부** · Yes. 인증 스키마·브라우저 동작·서버 권한의 최초 연결을 검증한다. Google 자체의 토큰 검증 알고리즘이나 라이브 외부 계정 동작을 흉내 내기 위한 운영 전용 우회 경로를 추가하지 않는다.

## 관련 문서

- [스펙](./spec.md)
- [태스크](./tasks.md)
- [결정 기록](./decisions.md)
