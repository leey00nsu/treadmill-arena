<p align="center">
  <a href="https://treadmill-arena.code-orangutan.site"><img src="./public/og/home.png" alt="Treadmill Arena · Live 3D racing" width="600" /></a>
</p>

<h1 align="center"><strong>Treadmill Arena</strong></h1>

<p align="center">
  <strong>A watermelon or a soda can — who stays on the treadmill longer?</strong>
</p>

<p align="center">
  <a href="https://treadmill-arena.code-orangutan.site"><img src="https://img.shields.io/badge/demo-live-blue" alt="Play live" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/pnpm-10.34.5-f69220" alt="pnpm 10.34.5" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#features">Features</a> ·
  <a href="#tech-stack">Tech Stack</a> ·
  <a href="https://treadmill-arena.code-orangutan.site/arena">Enter the arena</a>
</p>

<p align="center">
  <a href="./README.md"><img src="https://img.shields.io/badge/lang-ko-blue.svg" alt="한국어" /></a>
  <a href="./README.en.md"><img src="https://img.shields.io/badge/lang-en-red.svg" alt="English" /></a>
</p>

---

**Treadmill Arena** is a live 3D racing game where everyday objects compete to be the last one standing on an accelerating treadmill. Each race brings together 8–10 racers. You have 60 seconds to check the track, compare records and place a bet before cheering from the stands.

Races run around the clock. You can play as a guest without a Google account. Points are free and cannot be bought or cashed out.

## Table of Contents

- [Quick Start](#quick-start)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation & Setup](#installation--setup)
- [Project Structure](#project-structure)
- [Testing](#testing)
- [Docs](#docs)

## Quick Start

Install Node.js `22.23.2`, pnpm `10.34.5`, Docker Compose v2 and OpenSSL. Start Docker, then run the following commands in a fresh checkout to create a local session secret.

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

Open the [local arena](http://127.0.0.1:3000/arena). `pnpm dev:tools` starts the web app and race runner together and stores replays locally. Basic races work without Google, S3 or OpenAI credentials.

> **Local development only** · Test accounts and race results persist in the connected database. Check that `DATABASE_URL` points to your local development database before running the commands. If you already have an `.env` file, set `BETTER_AUTH_SECRET` to a random value of at least 32 characters.

Press `Ctrl+C` to stop both processes, then run `docker compose down`. The database volume persists.

## Features

- **Live spectating** · Switch between three cameras and see the same moment as everyone else, even when joining mid-race. After 60 seconds, an undecided race goes into double-speed overtime.
- **Racer gallery** · Rotate the 3D models in the [gallery](https://treadmill-arena.code-orangutan.site/racers) and compare mass, grip, bounce and recent results.
- **Point betting** · Back one racer per round. First through fourth pay 3×, 2×, 1.5× and 1× your stake, including the stake itself. Payouts round down to whole points. Fifth place and below pay nothing.
- **Crowd reactions** · Cheers and boos appear above your avatar. Use a golden megaphone or spend 30 points to put your own message on the billboard for 30 seconds.
- **Collectibles and rankings** · Mix and match avatars and titles from achievements and the shop. Carry your guest progress into a new account with Google. Only eligible members with public rankings appear on the [leaderboard](https://treadmill-arena.code-orangutan.site/rankings).

Round numbers restart at 1 each day in Korea. The date is set when betting opens, so a race keeps its number even if it ends after midnight.

## Tech Stack

| Area | Technology |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript, TanStack Query |
| UI | Tailwind CSS 4, Radix UI, 8bitcn, Galmuri, Pixelarticons |
| 3D | Three.js, Rapier 3D, Node.js Worker Threads |
| API | Next.js Route Handlers, Server-Sent Events (SSE) |
| Data & Auth | PostgreSQL 17, Drizzle ORM, Better Auth, Google OAuth |
| Deployment | Docker, Coolify |

When betting closes, a server worker simulates the race at 60 Hz with Rapier and produces a 20 Hz binary replay. Each browser uses the start time delivered over SSE and a synchronized clock to find its place in the replay. Three.js interpolates motion between frames.

## Installation & Setup

Start with the [environment template](./.env.example). For the app and database commands, shell variables take precedence over `.env.local`, followed by `.env`. Keep credentials out of Git.

| Setting | Configuration |
| --- | --- |
| Ports | Use `PORT=3001 pnpm dev:tools` for the web app. For PostgreSQL, change both `POSTGRES_PORT` and the port in `DATABASE_URL` in `.env`. |
| Google sign-in | Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register your actual origin followed by `/api/auth/callback/google` as the Google redirect URI. |
| Admin | List verified Google email addresses in `ADMIN_EMAILS`, separated by commas. Local tools can also create test admins. |
| Billboard | The server uses `OPENAI_API_KEY` and `OPENAI_MODEL` to moderate new messages. |

### Race runner

To run without the local tools, set `RACE_STORAGE_MODE=s3`, configure `RACE_S3_*` and supply a browser-accessible `RACE_PUBLIC_BASE_URL`. Run `pnpm dev` for the web app. Once it is ready, run `pnpm race:run` in a second terminal. Keep `pnpm dev:tools` stopped while using this setup on the same database.

### Database

If `pnpm db:check` fails, check `docker compose ps db` and the connection settings. Existing volumes retain their original credentials. After changing the schema, run `pnpm db:generate`, review the generated SQL and metadata, then apply them with `pnpm db:migrate`.

## Project Structure

| Path | Purpose |
| --- | --- |
| `src/app/` | Pages, layouts and API routes |
| `src/features/` | Race lifecycle, replay playback, betting and other game features |
| `src/entities/` | Domain models including racers |
| `src/shared/` | Shared UI, utilities, DB connection and schema |
| `drizzle/` | SQL migrations and metadata |
| `public/` | 3D models, pixel art and audio |
| `scripts/` | Race runner, local tools and database commands |
| `tests/` | Feature tests |

## Testing

```sh
pnpm lint
pnpm typecheck
pnpm build
```

Run the suites relevant to your changes.

```sh
pnpm test:auth
pnpm test:racers
pnpm test:race
pnpm test:wallet
pnpm test:betting
```

Use an isolated test database for integration tests. For example, `pnpm test:betting:db` requires a dedicated `BETTING_TEST_DATABASE_URL`. See [package.json](./package.json) for all scripts.

## Docs

- [Product requirements](./docs/prd/treadmill-arena-prd.md)
- [Local development tools](./docs/prd/local-dev-tools.md)
- [Authentication and access](./docs/prd/authentication-overview.md)
- [Physics and replays](./docs/prd/race-simulation-overview.md)
- [Race lifecycle](./docs/prd/race-lifecycle-overview.md)
- [Design system](./docs/designs/design-system.md)
- [Deployment and operations](./docs/prd/runtime-deployment.md)
- [Development guidelines](./docs/agents/constitution.md)
