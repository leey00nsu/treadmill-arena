set -eu
export TMPDIR="$W"
: "${PG_CONTAINER:?}"
test "$DATABASE_URL" = postgresql://postgres:fixture@127.0.0.1:56791/arena
export DATABASE_URL=${DATABASE_URL%/*}/finalsample
docker exec "$PG_CONTAINER" createdb -U postgres finalsample
pnpm db:migrate
pnpm db:seed:racers
export NODE_ENV=test
node "$W/evidence/bench.cjs" seed after
for db in baseline finalsample; do
 docker exec "$PG_CONTAINER" psql -qAt -U postgres -d "$db" -c "
 select md5(string_agg(md5((to_jsonb(r)-'compacted'-'archived_end_tick')::text),'' order by round_number)) from races r where round_number<=10000;
 select md5(string_agg(md5((to_jsonb(e)-'compacted')::text),'' order by e.id)) from race_entries e join races r on r.id=e.race_id where r.round_number<=10000;" > "$W/evidence/$db.md5"
done
cmp "$W/evidence/baseline.md5" "$W/evidence/finalsample.md5"
docker exec "$PG_CONTAINER" createdb -U postgres -T finalsample concurrent
DATABASE_URL=${DATABASE_URL%/*}/concurrent node "$W/evidence/bench.cjs" load after
node "$W/evidence/bench.cjs" compact after
docker exec "$PG_CONTAINER" createdb -U postgres -T finalsample reconstructed
DATABASE_URL=${DATABASE_URL%/*}/reconstructed node "$W/evidence/bench.cjs" rebuild after
