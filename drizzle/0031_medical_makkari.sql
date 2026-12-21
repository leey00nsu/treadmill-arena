-- The migrator holds the ALTER TABLE lock through the backfill and trigger installation.
ALTER TABLE "races" ADD COLUMN "round_date" date;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "daily_round_number" integer;--> statement-breakpoint
WITH numbered AS (
  SELECT id, (created_at AT TIME ZONE 'Asia/Seoul')::date AS opened,
    row_number() OVER (
      PARTITION BY (created_at AT TIME ZONE 'Asia/Seoul')::date ORDER BY round_number
    ) AS n
  FROM races
)
UPDATE races r SET round_date = numbered.opened, daily_round_number = numbered.n
FROM numbered WHERE numbered.id = r.id;
--> statement-breakpoint
ALTER TABLE "races" ALTER COLUMN "round_date" SET NOT NULL,
  ALTER COLUMN "daily_round_number" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "races_daily_round_unique" ON "races" USING btree ("round_date","daily_round_number");--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_daily_round_positive" CHECK ("races"."daily_round_number" > 0);
--> statement-breakpoint
CREATE FUNCTION arena_assign_daily_round() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.round_date, NEW.daily_round_number) IS DISTINCT FROM (OLD.round_date, OLD.daily_round_number) THEN
      RAISE EXCEPTION 'Daily round is fixed at scheduling';
    END IF;
    RETURN NEW;
  END IF;

  NEW.round_date := (NEW.created_at AT TIME ZONE 'Asia/Seoul')::date;
  -- Separate statements so READ COMMITTED sees inserts committed during the wait.
  PERFORM pg_advisory_xact_lock(1734439528, NEW.round_date - DATE '2000-01-01');
  SELECT coalesce(max(daily_round_number), 0) + 1 INTO NEW.daily_round_number
    FROM public.races WHERE round_date = NEW.round_date;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER races_assign_daily_round
  BEFORE INSERT OR UPDATE OF round_date, daily_round_number ON races
  FOR EACH ROW EXECUTE FUNCTION arena_assign_daily_round();
