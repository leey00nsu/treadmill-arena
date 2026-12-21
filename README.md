<p align="center">
  <a href="https://treadmill-arena.code-orangutan.site"><img src="./public/og/home.png" alt="Treadmill Arena · 실시간 3D 레이스" width="600" /></a>
</p>

<h1 align="center"><strong>Treadmill Arena</strong></h1>

<p align="center">
  <strong>수박과 콜라 캔, 누가 러닝머신 위에서 더 오래 버틸까요?</strong>
</p>

<p align="center">
  <a href="https://treadmill-arena.code-orangutan.site"><img src="https://img.shields.io/badge/demo-live-blue" alt="게임 플레이" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/pnpm-10.34.5-f69220" alt="pnpm 10.34.5" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#주요-기능">주요 기능</a> ·
  <a href="#기술-스택">기술 스택</a> ·
  <a href="https://treadmill-arena.code-orangutan.site/arena">경기장 입장하기</a>
</p>

<p align="center">
  <a href="./README.md"><img src="https://img.shields.io/badge/lang-ko-blue.svg" alt="한국어" /></a>
  <a href="./README.en.md"><img src="https://img.shields.io/badge/lang-en-red.svg" alt="English" /></a>
</p>

---

**Treadmill Arena**는 일상 속 물건들이 점점 빨라지는 러닝머신 위에서 마지막 한 자리를 놓고 겨루는 실시간 3D 레이스 게임입니다. 매 경기 8~10명의 레이서가 출전합니다. 베팅이 열리는 60초 동안 트랙 조건과 레이서 전적을 살펴보고, 출발하면 관중석에서 내 레이서를 응원하세요.

경기는 24시간 자동으로 이어집니다. Google 계정 없이 게스트로 바로 참여할 수 있고, 게임 포인트는 무료로만 얻으며 현금으로 바꿀 수 없습니다.

## 목차

- [Quick Start](#quick-start)
- [주요 기능](#주요-기능)
- [기술 스택](#기술-스택)
- [설치 및 설정](#설치-및-설정)
- [프로젝트 구조](#프로젝트-구조)
- [테스트](#테스트)
- [문서](#문서)

## Quick Start

Node.js `22.23.2`, pnpm `10.34.5`, Docker Compose v2와 OpenSSL을 준비하고 Docker를 실행하세요. 아래 명령은 새로 복제한 저장소에서 로컬 인증 키를 한 번 생성합니다.

```sh
git clone https://github.com/leey00nsu/treadmill-arena.git
cd treadmill-arena
pnpm install --frozen-lockfile

if [ ! -f .env ]; then
  sed "s/^BETTER_AUTH_SECRET=$/BETTER_AUTH_SECRET=$(openssl rand -hex 32)/" .env.example > .env
fi

docker compose up -d --wait db
pnpm db:check
pnpm db:migrate
pnpm db:seed:racers
pnpm dev:tools
```

브라우저에서 [로컬 경기장](http://127.0.0.1:3000/arena)을 여세요. `pnpm dev:tools`가 웹과 경주 실행기를 함께 띄우고 리플레이를 로컬에 저장합니다. 기본 경주에는 Google, S3, OpenAI 키가 필요 없습니다.

> **로컬 전용** · 개발 도구에서 만든 계정과 경기 결과는 연결된 DB에 남습니다. 실행 전에 `DATABASE_URL`이 로컬 개발 DB를 가리키는지 확인하세요. 기존 `.env`를 사용한다면 `BETTER_AUTH_SECRET`에 32자 이상의 무작위 값을 설정하세요.

종료할 때는 `Ctrl+C`로 두 프로세스를 멈춘 뒤 `docker compose down`을 실행하세요. DB 데이터는 볼륨에 남습니다.

## 주요 기능

- **실시간 관전** · 세 가지 카메라로 경주를 따라가세요. 도중에 들어와도 다른 관중과 같은 장면을 봅니다. 60초가 지나도 승부가 나지 않으면 2배속 연장전이 시작됩니다.
- **레이서 도감** · [도감](https://treadmill-arena.code-orangutan.site/racers)에서 레이서를 돌려 보며 무게, 접지력, 탄성, 최근 성적을 비교할 수 있습니다.
- **포인트 베팅** · 한 경기에 한 레이서를 선택합니다. 1~4위는 순서대로 원금을 포함해 3배, 2배, 1.5배, 1배를 받고 소수점 이하는 버립니다. 5위 이하는 지급액이 없습니다.
- **관중석** · 내 아바타 위에 응원과 야유가 말풍선으로 뜹니다. 황금 확성기로 눈길을 끌거나 30P로 전광판에 30초 동안 직접 쓴 문구를 띄울 수 있습니다.
- **수집과 랭킹** · 업적과 상점에서 얻은 아바타와 칭호를 조합하세요. 게스트 기록은 새 Google 회원 계정으로 이어갈 수 있습니다. [랭킹](https://treadmill-arena.code-orangutan.site/rankings)에는 공개 조건을 충족한 회원만 표시됩니다.

라운드 번호는 한국 시간으로 매일 1부터 시작합니다. 베팅이 열린 날짜를 기준으로 삼아 자정을 넘겨 끝나는 경기도 번호가 바뀌지 않습니다.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript, TanStack Query |
| UI | Tailwind CSS 4, Radix UI, 8bitcn, Galmuri, Pixelarticons |
| 3D | Three.js, Rapier 3D, Node.js Worker Threads |
| API | Next.js Route Handlers, Server-Sent Events (SSE) |
| Data & Auth | PostgreSQL 17, Drizzle ORM, Better Auth, Google OAuth |
| Deployment | Docker, Coolify |

베팅이 닫히면 서버 워커가 Rapier로 초당 60회 물리를 계산하고 초당 20프레임의 바이너리 리플레이를 만듭니다. 브라우저는 SSE로 받은 경기 시작 시각과 서버 시계를 기준으로 재생 위치를 정하고, Three.js로 프레임 사이의 움직임을 보간합니다.

## 설치 및 설정

[환경변수 예시](./.env.example)를 기준으로 설정하세요. 앱과 DB 명령은 셸 환경변수, `.env.local`, `.env` 순으로 값을 우선합니다. 실제 키와 비밀번호는 커밋하지 마세요.

| 설정 | 사용 방법 |
| --- | --- |
| 포트 | 웹은 `PORT=3001 pnpm dev:tools`로 변경합니다. DB는 `.env`의 `POSTGRES_PORT`와 `DATABASE_URL`의 포트를 함께 변경합니다. |
| Google 로그인 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`을 설정합니다. Google에 등록할 리디렉션 URI는 실제 접속 주소 뒤에 `/api/auth/callback/google`을 붙입니다. |
| 관리자 | `ADMIN_EMAILS`에 인증된 Google 이메일을 쉼표로 구분해 등록합니다. 로컬 도구에서는 테스트 관리자를 만들 수 있습니다. |
| 전광판 | 새 문구를 검토할 때 서버에서 `OPENAI_API_KEY`와 `OPENAI_MODEL`을 사용합니다. |

### 경주 실행기

로컬 도구 없이 실행하려면 `RACE_STORAGE_MODE=s3`로 두고 `RACE_S3_*`와 브라우저에서 접근할 수 있는 `RACE_PUBLIC_BASE_URL`을 설정하세요. `pnpm dev`는 웹만 실행합니다. 웹이 준비되면 별도 터미널에서 `pnpm race:run`을 실행하세요. 같은 DB에 `pnpm dev:tools`를 동시에 실행하지 마세요.

### 데이터베이스

`pnpm db:check`에서 연결에 실패하면 `docker compose ps db`와 DB 접속 정보를 확인하세요. 기존 볼륨은 최초 생성 시 설정한 계정과 비밀번호를 유지합니다. 스키마를 바꾼 경우 `pnpm db:generate`로 만든 SQL과 메타데이터를 검토한 뒤 `pnpm db:migrate`로 적용합니다.

## 프로젝트 구조

| 경로 | 역할 |
| --- | --- |
| `src/app/` | 페이지, 레이아웃, API 라우트 |
| `src/features/` | 경주 진행, 리플레이 재생, 베팅 등 게임 기능 |
| `src/entities/` | 레이서 등 도메인 모델 |
| `src/shared/` | 공용 UI, 유틸리티, DB 연결과 스키마 |
| `drizzle/` | SQL 마이그레이션과 메타데이터 |
| `public/` | 3D 모델, 픽셀 그래픽, 사운드 |
| `scripts/` | 경주 실행기, 로컬 도구, DB 명령 |
| `tests/` | 기능별 테스트 |

## 테스트

```sh
pnpm lint
pnpm typecheck
pnpm build
```

기능별로 필요한 테스트를 선택해 실행하세요.

```sh
pnpm test:auth
pnpm test:racers
pnpm test:race
pnpm test:wallet
pnpm test:betting
```

DB 통합 테스트에는 별도의 테스트 DB를 사용하세요. 예를 들어 `pnpm test:betting:db`는 전용 `BETTING_TEST_DATABASE_URL`이 필요합니다. 전체 명령은 [package.json](./package.json)에서 확인할 수 있습니다.

## 문서

- [제품 요구사항](./docs/prd/treadmill-arena-prd.md)
- [로컬 개발 도구](./docs/prd/local-dev-tools.md)
- [인증과 권한](./docs/prd/authentication-overview.md)
- [물리 시뮬레이션과 리플레이](./docs/prd/race-simulation-overview.md)
- [자동 경주 사이클](./docs/prd/race-lifecycle-overview.md)
- [디자인 시스템](./docs/designs/design-system.md)
- [배포와 운영](./docs/prd/runtime-deployment.md)
- [개발 원칙](./docs/agents/constitution.md)
