# Race retention measurements

Measured 2026-12-16 UTC on a single Darwin arm64 25.5.0 host. Node 22.23.2, pnpm 10.34.5, Docker Desktop local postgres:17 image 97fb53376be3 (PostgreSQL 17.12, 128 MB shared buffers, fsync on), bind-mounted external disk. Only synthetic data was used. Baseline code was 4089fe8 with migrations through 0024. The after run used the same working directory with the retention implementation and 0025. All timestamps in JSON are UTC. No application credentials or production records are required.

## Replay the experiment

Copy the scripts from this folder into a fresh temporary folder as below. Use a disposable checkout of 4089fe8, then apply the task code and migration in that same checkout before the second phase. Use an available loopback port 56791, local cached dependencies and image. The fixture-only password and database names are checked by the scripts. Re-run with a new folder and container. Never point these scripts at an existing application database.

```sh
# Run from the project root. Set EVIDENCE to this artifact directory.
export W="$(mktemp -d /Volumes/sn850x/mac-cache/treadmill-arena/tmp/retention01.XXXXXX)"
export TMPDIR="$W" PG_CONTAINER="retention01-$(date +%s)"
mkdir "$W/evidence"
cp "$EVIDENCE"/*.sh "$W/evidence/"
for f in bench.cjs results.cjs; do cp "$EVIDENCE/$f.txt" "$W/evidence/$f"; done
export DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:56791/arena
docker run --pull=never --name "$PG_CONTAINER" -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=arena -p 127.0.0.1:56791:5432 -v "$W/pgdata:/var/lib/postgresql/data" -d postgres:17
until docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d arena; do sleep 1; done
bash "$W/evidence/before.sh"
# Apply the retention changes in the working checkout here.
bash "$W/evidence/after.sh"
node "$W/evidence/results.cjs" > "$W/evidence/summary.json"
docker stop "$PG_CONTAINER"
```

The shell scripts consolidate the commands used in development. The first seed completed before correcting zero padding in the lookup ID generator. The baseline query was then measured on the existing rows. The original DB anchor was recovered from max(finished_at) and is included as origin in seed-before.json. The synthetic announcer shuffle seed retains the initial space padding for reproducibility. Cue keys are template data and are not used as lookup IDs. Each replay directory ID is zero-padded. The two MD5 files compare the original races and entries separately, ordered by round and entry ID, omitting only newly introduced columns. A mismatched regeneration was rejected before compaction. The retained run passed both comparisons.

## Data and calculations

- Seed 42. Five real worker outputs with current track settings, 8 entrants or 10 for BRAWL, base catalog collision data, prepared results without the collision stream, strong counts and announcer data. Replicated 2,000 times each at 700 per day for 10,000 completed races and 84,000 entries. This storage workload has no player-generated activity. The 100,000-row URL experiment adds 90,000 full race rows in a clone without extra entry rows. Only the races table participates in that lookup.
- Each refs tuple is [PostgreSQL execution ms, shared hit blocks, shared read blocks]. Every lookup uses the application SQL, 32 hits and 32 misses in the same order. Three EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) warmups precede 20 recorded executions. Each raw file also retains one actual plan. Median averages observations 10 and 11 after sorting. P95 uses observation 19. Total blocks are root plan hits plus reads. Shared reads may be served by the OS cache.
- seed-before and indexed-after compare the same original 10,000 rows across migration. long-before and long-after compare the same 100,000 rows across migration. seed-after is an independent regeneration with the same logical inputs. compact-after measures the regeneration after 510 batches of 10, keeping exactly the latest 4,900 detailed. With the moving DB clock the final preview already classified six more as due. The benchmark stopped at 5,100 to fix cohort sizes. Production continues scanning.
- Storage reports sum(pg_column_size(row)), main heap, primary and secondary indexes, TOAST including its index, and pg_total_relation_size separately in bytes. Total includes auxiliary forks. The row-size sum and relation sizes are different measures. Rebuild uses isolated LIKE INCLUDING ALL tables with ordered inserts and VACUUM ANALYZE. No return of filesystem space is assumed.
- load files contain 20 [start, finish, settlement] wall-clock ms triples from actual store.advance and settlePending calls on separate DB clones. Each starts with an already published LOCKED round, one 100-point winning stake and a controlled test clock. The after case starts an unthrottled ten-race batch on another connection for each sample. The fixture checks T+4 seconds, scheduled finish, 20 credits of 300 and a final balance of 6,000. This measures service latency and logical deadlines, not network publication or real-time scheduling under production load.
- Batch runtime excludes production sleeps. WAL is a cluster-wide insert-LSN difference around compaction. It can include background activity and full-page images. The batch modifies 5,100 race and 42,840 entry rows. No cleanup writes occur in the baseline. The larger index footprint, row churn and WAL are costs of cleanup. Timing varies with host work and disk cache. No claim of production throughput is made.
- The annual estimate is for races and race_entries only. Baseline bytes = total baseline × 255,500 / 10,000. Retained bytes = rebuilt cold total × 250,600 / 5,100 + rebuilt hot total. Divide by 2^30 for GiB. It excludes player activity, other tables and indexes, WAL, temporary bloat, backups and replay files.

## Results

| Sample | Median ms | P95 ms | Median shared blocks |
| --- | ---: | ---: | ---: |
| 10k original | 4.9575 | 5.828 | 1,201 |
| 10k indexed | 0.564 | 0.737 | 164 |
| 10k compacted | 0.5945 | 0.781 | 164 |
| 100k original | 41.1245 | 51.741 | 11,201 |
| 100k indexed | 0.613 | 0.761 | 230 |

The 100k plan changed from sequential to bitmap heap scan. Median shared reads went from 10,513 to 0. Row bytes fell from 370,629,621 to 190,607,740. Actual relation allocation grew from 422,608,896 to 431,439,872 bytes. A fresh reconstruction used 228,376,576 bytes. The annual model gives 10.06 GiB before and 1.15 GiB after for the two tables. The batch used 270,600,720 WAL bytes in 47.22 seconds, with zero failures. Preview took 2.20 seconds.

| Operation | Median before / after ms | P95 before / after ms |
| --- | ---: | ---: |
| Start | 2.1925 / 4.262 | 4.519 / 5.935 |
| Finish | 7.8475 / 10.710 | 14.670 / 16.001 |
| Settlement | 8.809 / 13.5845 | 17.519 / 15.985 |

Both workloads passed all 20 timing and settlement assertions with zero errors. Higher median latencies are a measured tradeoff. See summary.json for ranges, calculation inputs and reduction percentages.
