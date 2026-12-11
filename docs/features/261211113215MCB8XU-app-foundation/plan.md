# Implementation Plan: 앱·DB 개발 기반

## 개요

- **기능 ID**: 261211113215MCB8XU
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261211113215MCB8XU-app-foundation/decisions.md
- **Plan 검수 Decision**: 결정: changes_requested — AC-1~AC-3 관찰 기준 보강
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 135a505222332dc3d69abdea941b5429b2bcacaabb7844fdaff37fb59e9ef18f
- **Plan 검수 Plan Hash**: a9b69f828ce3937c37495619e536dcde9cde1b6d2c23c5045355ef99dcf8e1aa

## 기술 스택

| 구분 | 선택 | 적용 범위 |
| --- | --- | --- |
| 실행 환경 | Node.js 22, pnpm 10 | Node 기준 버전과 `packageManager` 및 락파일을 기록한다. |
| 웹 앱 | Next.js App Router, TypeScript strict, Tailwind CSS, shadcn/ui, ESLint | 호환되는 안정 릴리스를 설치하고 실제 버전을 락파일에 고정한다. |
| 데이터 | PostgreSQL 17, Docker Compose, Drizzle ORM·Kit, `pg` | Compose는 로컬 개발 DB만 실행한다. 앱 서버와 DB 확인 명령에서 같은 PostgreSQL 드라이버를 사용한다. |

Next.js 설치와 ESLint CLI 구성, 기존 Next.js 앱에 shadcn/ui를 설정하는 방법은 공식 문서를 따른다. [Next.js 설치](https://nextjs.org/docs/app/getting-started/installation) · [Next.js ESLint](https://nextjs.org/docs/app/api-reference/config/eslint) · [shadcn/ui Next.js](https://ui.shadcn.com/docs/installation/next)

PostgreSQL 연결과 마이그레이션 생성·적용은 Drizzle 문서를 따른다. [PostgreSQL 시작하기](https://orm.drizzle.team/docs/get-started-postgresql) · [Drizzle Kit generate](https://orm.drizzle.team/docs/drizzle-kit-generate) · [Drizzle Kit migrate](https://orm.drizzle.team/docs/drizzle-kit-migrate)

## 아키텍처

### 앱 진입점

- `src/app`이 Next.js 라우팅·레이아웃과 전역 스타일을 소유한다. shadcn/ui 별칭은 `src/shared/ui`와 `src/shared/lib`를 가리킨다. 첫 페이지에 `Treadmill Arena` 제목과 이름이 `개발 환경`인 `status` 역할의 shadcn/ui `Badge`를 둔다. `Badge`는 `@/shared/ui/badge`에서 가져오며 Tailwind의 `inline-flex`를 적용한다.
- `@/*`는 `src/*`를 가리킨다. 페이지와 상위 FSD 레이어는 공유 모듈을 쓸 수 있고, 공유 모듈은 앱 라우트와 도메인 레이어를 참조하지 않는다. 실제 파일이 생기는 레이어만 만든다.
- 기본 페이지는 DB 연결이나 외부 폰트 요청 없이 렌더링한다. Scaffold를 사용한다면 임시 경로에서 생성하고, 기존 루트 `AGENTS.md`와 `docs/`를 보존한다.

### 연결과 마이그레이션

- 로컬 Compose의 `db` 서비스에 named volume과 readiness health check를 둔다. 포트는 루프백에 게시하고 충돌 시 로컬 포트 설정과 `DATABASE_URL`을 함께 바꿀 수 있게 한다. [Compose services ports](https://docs.docker.com/reference/compose-file/services/#ports)
- `.env.example`에서 로컬 전용 접속 예시를 제공하고, README에서 `.env`로 복사하는 절차를 설명한다. Next.js·Drizzle Kit·DB 확인 명령의 공통 변수는 `DATABASE_URL`이다. 명시적으로 주입한 환경변수가 파일 값보다 우선한다. Git에는 예시 파일만 추적한다.
- `src/shared/db/connection.ts`는 실행 시점에 `pg` 연결을 만들고 Drizzle 클라이언트를 제공한다. 앱을 번들링할 때 연결을 시도하지 않는다. 서버 진입점에서만 연결 모듈을 사용하고 공유 UI export를 통해 노출하지 않는다.
- `pnpm db:generate`는 타입 스키마에서 마이그레이션을 생성하고, `pnpm db:migrate`는 SQL·메타데이터를 현재 DB에 적용한다. 첫 체크아웃에서도 적용 명령이 정상 종료하도록 `pnpm db:generate --custom --name=baseline`으로 기준 마이그레이션을 생성해 추적하고, 최초 SQL에는 확인용 `SELECT 1`을 둔다. 실제 테이블 생성은 후속 Feature의 마이그레이션이 맡는다.
- `pnpm db:check`는 같은 연결 코드에서 `SELECT 1`을 실행하고 종료 전에 연결을 닫는다. 설정 누락·접속 실패에는 짧은 연결 제한 시간과 비정상 종료 코드를 적용한다. 오류 원문 대신 정해진 안내 문구를 출력한다.

### 완료 검사

- `pnpm lint`, `pnpm typecheck`, `pnpm build`를 별도 스크립트로 노출한다. 타입 검사는 Next.js 타입을 생성한 뒤 `tsc --noEmit`을 실행해 첫 체크아웃에서도 빌드에 선행할 수 있게 한다.
- `lee-spec-kit config --checks-file`로 세 명령을 `workflow.featureChecks`에 등록한다. 각 항목은 `command: "pnpm"`에 `args: ["lint"]`, `["typecheck"]`, `["build"]`를 각각 지정한다. 의존성 설치는 README의 선행 절차이며 검사 자체에는 DB와 앱 서버가 필요 없다.

## 파일 구조

```text
README.md
.node-version
.env.example
.gitignore
compose.yaml
components.json
drizzle.config.ts
drizzle/                   # Kit가 생성한 SQL과 메타데이터
package.json
pnpm-lock.yaml
scripts/
└── db-check.ts
src/
├── app/
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
└── shared/
    ├── db/
    │   ├── connection.ts
    │   └── schema.ts
    ├── lib/
    │   └── utils.ts
    └── ui/                # 첫 화면에 실제로 쓰이는 shadcn/ui 컴포넌트
```

루트에 TypeScript·ESLint·PostCSS 설정을 두고, `docs/.lee-spec-kit.json`은 검사 목록만 갱신한다.

## 구현 순서

| 작업 | 범위 | 완료 근거 |
| --- | --- | --- |
| 앱 기반 구성 | Node·pnpm과 의존성 고정, App Router·FSD·shadcn/ui 배치 | HTTP 200, 공용 UI 렌더링, DB 없이 빌드 |
| DB 연결과 마이그레이션 | 로컬 Compose·환경 설정·Drizzle·연결 확인 명령 | Compose 준비 완료, `SELECT 1`, 격리 DB에서 마이그레이션 적용·재실행, 실패 경로 확인 |
| 온보딩과 완료 검사 | README, 프로젝트 개발 규칙, lee-spec-kit 완료 검사 | 새 체크아웃에서 README 실행, 세 검사 통과와 검사 설정 확인 |

세 번째 작업의 `tasks.md` `Docs`에 온보딩 문서와 개발 원칙을 연결한다. 작업 공간을 준비할 때 등록한 PRD 원문과 색인도 이 목록에 연결해 기준선 커밋의 문서 출처를 남긴다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: App Router와 FSD 경계, 로컬 PostgreSQL 실행 방식과 Drizzle 마이그레이션 관리 방식이 후속 Feature의 개발 계약을 결정한다. [결정 기록](./decisions.md)을 참고한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: ADD
- **System architecture**: ADD
- **Onboarding entrypoint**: ADD
- **Operational/runtime contract**: ADD
- **Reason**: 작업 공간 준비의 기준선 커밋 `a5c4058`에 사용자가 제공한 PRD 원문을 등록하고 PRD 색인을 갱신했다. README에 초기 앱·DB 디렉터리 책임, 새 체크아웃 절차, 개발 DB와 완료 검사 계약을 기록했다.
- **Targets**: docs:prd/treadmill-arena-prd.md, docs:prd/README.md, project:README.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| engineering-agent-policy | UPDATE | docs:agents/constitution.md | 기존 템플릿에 채택한 Node·pnpm 기준, FSD 의존 방향, 자격증명 관리 원칙을 반영한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 새 체크아웃에서 앱을 띄우고, 로컬 PostgreSQL 연결을 확인하고, Drizzle 마이그레이션을 생성·적용·재실행하며, 완료 검사를 실행할 수 있다.
- **전제조건**: Node.js 22, pnpm 10, 의존성 설치. DB 검증에는 동작 중인 Compose 엔진과 테스트용으로 분리한 PostgreSQL DB가 필요하다.
- **성공 후 보장**: HTTP 200과 공용 UI 렌더링을 확인할 수 있고, 재실행 후에도 적용된 마이그레이션 기록과 테스트 데이터가 그대로 유지된다. lint·typecheck·build는 DB와 개발 서버를 내려둔 상태에서 실행된다.
- **중요한 실패 후 보장**: 연결 불가·설정 누락 시 DB 확인 명령이 실패를 보고하며, 출력에 비밀번호·연결 URL이 없다. 모든 DB 검증과 종료는 이 작업에서 생성한 Compose 프로젝트·볼륨·격리 DB에 한정한다.
- **의도적으로 지원하지 않는 사례**: 외부 PostgreSQL 운영 관리, 운영 배포, 도메인 스키마·OAuth 시작 절차.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-1 / FR-1 | NONE | HTTP·브라우저 스모크 | 잘못된 라우트, Tailwind·공용 UI 별칭 누락 | HTTP 200, 공유 `Badge` import, 역할 `status`·이름 `개발 환경`인 요소의 계산된 `display: inline-flex` |
| AC-2 / FR-2 | NONE | PostgreSQL 통합 스모크 | 문서와 다른 연결 대상, SQL 미적용, 재실행 시 중복 실행 | 독립 DB에서 같은 `pnpm db:migrate --config <검증 설정>` 명령을 두 번 실행해 모두 종료 코드 0인지 확인한다. `psql`로 첫 적용에서 생긴 fixture 행과 마이그레이션 이력이 두 번째 실행 후에도 동일한지 확인한다. |
| AC-3 / FR-2 | NONE | CLI 실패·Git 추적 검사 | 실패가 성공 종료로 기록되거나 오류 출력에 자격증명이 노출됨 | 로드할 환경 파일 없이 `DATABASE_URL`을 제거한 경우와, 닫힌 루프백 포트·구별되는 합성 비밀번호를 사용한 경우의 종료 코드와 stdout·stderr를 확인한다. 실패 출력에 합성 URL과 비밀번호가 없어야 하며 정상 URL 복구 후 다시 종료 코드 0을 확인한다. `git check-ignore`와 `git ls-files`로 추적 경계를 확인한다. |
| AC-4 / FR-3 | NONE | 정적 검사·빌드·완료 설정 확인 | 생성된 타입이나 DB가 없으면 빌드 불가, 검증 명령 누락 | 새 체크아웃의 세 명령 종료 코드, CLI가 읽은 검사 목록, 이후 `local verify` 결과 |

### 의도적으로 제외하는 테스트

- 프레임워크 자체 동작을 검증하는 영구 브라우저 테스트와 마이그레이션 전용 테스트 프레임워크는 추가하지 않는다. 실제 PostgreSQL과 앱의 정상 진입점으로 검증한다.
- 예제 마이그레이션은 기준 마이그레이션을 복사한 임시 스키마·설정·출력 경로에서 `db:generate`로 만든다. `IF NOT EXISTS` 없는 `CREATE TABLE`과 기본 키를 가진 샘플 행의 `INSERT`를 사용해 같은 SQL을 두 번 실행하면 실패하게 한다. 임시 fixture를 커밋하지 않는다.

### 검증 실행

- **구현 중** · `pnpm lint`, `pnpm typecheck`, `docker compose config --quiet`로 해당 변경부터 점검한다.
- **태스크 완료 전** · 앱은 `pnpm dev`와 HTTP·브라우저 확인을 수행한다. DB는 건강 상태를 기다린 뒤 `pnpm db:check`, 기준 마이그레이션 적용, 격리 DB의 fixture 적용·재적용, 실패·미출력 검증을 수행한다.
- **Feature 완료 전** · 별도 체크아웃에서 `pnpm install --frozen-lockfile`로 설치하고 README 경로를 따라 앱·DB를 재현한다. 앱과 테스트 DB를 종료한 상태에서 `pnpm lint`, `pnpm typecheck`, `pnpm build`를 순서대로 실행하고 같은 세 명령을 `local verify`로 확인한다.
- **수동/UI 검증** · 첫 화면 HTTP 200, `Treadmill Arena` 제목과 공용 `Badge`의 접근성 역할·이름 및 계산된 `display: inline-flex`를 확인한다. DB 스모크는 명령별 종료 코드와 DB 조회 결과를 `tasks.md`에 기록하되 환경파일 값은 남기지 않는다.
- **전체 테스트 필요 여부** · Yes. 초기 기반 전체를 대상으로 세 완료 검사와 앱·DB 스모크를 실행한다. 별도 제품 테스트 스위트는 이 Feature에서 추가하지 않는다.

## 관련 문서

- [Spec](./spec.md)
- [Tasks](./tasks.md)
- [Decisions](./decisions.md)
