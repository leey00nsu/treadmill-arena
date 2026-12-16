set -eu
export TMPDIR="$W"
: "${PG_CONTAINER:?}"
test "$DATABASE_URL" = postgresql://postgres:fixture@127.0.0.1:56791/arena
pnpm build:race
for db in refs arena; do DATABASE_URL=${DATABASE_URL%/*}/$db pnpm db:migrate; done
DATABASE_URL=${DATABASE_URL%/*}/refs node "$W/evidence/bench.cjs" long after
node "$W/evidence/bench.cjs" indexed after
bash "$W/evidence/verify.sh"
