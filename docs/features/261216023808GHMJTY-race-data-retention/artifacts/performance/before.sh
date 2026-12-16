set -eu
: "${W:?}" "${PG_CONTAINER:?}"
export TMPDIR="$W"
test "$DATABASE_URL" = postgresql://postgres:fixture@127.0.0.1:56791/arena
pnpm install --frozen-lockfile --offline
pnpm db:migrate
pnpm db:seed:racers
pnpm build:race
export NODE_ENV=test
node "$W/evidence/bench.cjs" seed before
docker exec "$PG_CONTAINER" createdb -U postgres -T arena refs
DATABASE_URL=${DATABASE_URL%/*}/refs node "$W/evidence/bench.cjs" long before
docker exec "$PG_CONTAINER" createdb -U postgres -T arena baseline
DATABASE_URL=${DATABASE_URL%/*}/baseline node "$W/evidence/bench.cjs" load before
