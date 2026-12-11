# Treadmill Arena

Treadmill Arena는 일상 사물이 런닝머신 위에서 경쟁하는 3D 관전 웹 게임입니다. 이 문서는 로컬에서 웹 앱과 PostgreSQL을 실행하는 방법을 안내합니다.

## 1. 개발 환경 준비

- Node.js 22.x와 pnpm 10.x를 사용합니다. 기준 버전은 `.node-version`의 Node.js `22.23.2`와 `package.json`의 `packageManager`에 명시된 pnpm `10.34.5`입니다.
- 로컬 DB를 실행하려면 Docker 엔진을 켜고 `docker compose`를 사용할 수 있어야 합니다.

저장소 루트에서 의존성을 설치하고, 처음 설정하는 경우 `.env.example`을 `.env`로 복사합니다.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
cp -n .env.example .env
```

## 2. 로컬 PostgreSQL 실행과 연결 확인

Compose는 루트 `.env`의 `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`로 PostgreSQL 17을 초기화합니다. 예시 파일에는 로컬 개발용 값이 들어 있습니다. `POSTGRES_PASSWORD`는 필수입니다. 앱, Drizzle Kit, DB 확인 명령은 `DATABASE_URL`을 사용합니다. 셸에 이미 설정된 환경변수는 파일 값보다 우선하며, 앱과 DB 명령에서 `.env.local` 값이 `.env`를 덮어쓸 수 있습니다. 로컬 DB에 연결할 때는 URL의 사용자, 비밀번호, DB 이름과 포트를 Compose 설정과 맞춥니다.

호스트의 `5432` 포트가 사용 중이면 `.env`의 `POSTGRES_PORT`를 비어 있는 포트(예: `5433`)로 바꾸고 `DATABASE_URL`의 `127.0.0.1:5432`도 `127.0.0.1:5433`으로 바꿉니다. 컨테이너 내부 포트는 `5432`입니다. PostgreSQL은 호스트의 `127.0.0.1`에만 게시됩니다.

```sh
docker compose config --quiet
docker compose up -d --wait db
pnpm db:check
```

`db:check`는 `SELECT 1`을 실행하고 연결을 닫습니다. 성공하면 `Database connection OK.`가 표시됩니다. 실패하면 `docker compose ps db`로 서비스 상태를 확인하고 `.env`와 셸 환경변수의 연결 설정을 점검합니다. 기존 `postgres-data` 볼륨에는 최초 초기화 때의 사용자, 비밀번호, DB가 유지됩니다.

## 3. 마이그레이션 적용

이미 저장소에 있는 기준 마이그레이션을 적용합니다.

```sh
pnpm db:migrate
```

Drizzle은 `DATABASE_URL`이 가리키는 DB에 아직 적용하지 않은 마이그레이션을 실행합니다. 같은 DB에서 다시 실행해도 이미 적용한 마이그레이션은 건너뜁니다.

`src/shared/db/schema.ts`를 변경한 경우 먼저 새 마이그레이션을 생성합니다. 생성된 `drizzle/`의 SQL과 메타데이터를 검토하고 스키마 변경과 함께 Git으로 관리합니다.

```sh
pnpm db:generate
pnpm db:migrate
```

## 4. 웹 앱 실행

```sh
pnpm dev
```

브라우저에서 `http://localhost:3000`을 열어 `Treadmill Arena` 제목과 `개발 환경` 배지가 보이는지 확인합니다. `3000`이 사용 중이면 터미널에 출력된 URL을 확인하거나 `pnpm dev --port 3001`로 빈 포트를 지정합니다. 첫 화면은 DB 없이도 열 수 있습니다.

## 5. 종료와 검사

개발 서버 터미널에서 `Ctrl+C`로 앱을 종료한 뒤 다음 명령을 실행합니다. `docker compose down`은 로컬 DB 컨테이너를 내리며 `postgres-data` 볼륨의 데이터를 보존합니다.

```sh
docker compose down
pnpm lint
pnpm typecheck
pnpm build
```

세 검사에는 실행 중인 앱이나 DB가 필요 없습니다. `pnpm typecheck`는 Next.js 타입을 생성한 뒤 TypeScript를 검사하므로 빌드 전에 실행할 수 있습니다.

## 주요 파일

| 경로 | 역할 |
| --- | --- |
| `src/app/` | Next.js 라우트, 레이아웃, 전역 스타일 |
| `src/shared/ui/`, `src/shared/lib/` | 공용 UI와 유틸리티 |
| `src/shared/db/` | 서버에서 사용하는 PostgreSQL 연결과 Drizzle 스키마 |
| `drizzle.config.ts`, `drizzle/` | 마이그레이션 설정, SQL, 메타데이터 |
| `scripts/db-check.ts`, `scripts/load-db-env.ts` | DB 연결 확인과 DB 명령의 환경변수 로딩 |
| `compose.yaml`, `.env.example` | 로컬 DB 서비스와 환경변수 예시 |

실제 로컬 설정과 자격증명은 Git에서 제외되는 `.env` 계열 파일이나 셸 환경에 둡니다. 환경 파일 중 Git으로 공유하는 파일은 예시인 `.env.example`입니다. 레이어 의존성과 개발 원칙은 [프로젝트 개발 원칙](docs/agents/constitution.md)을 참고하세요.
