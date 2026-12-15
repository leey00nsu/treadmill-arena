ALTER TABLE "runtime_deployment" ADD COLUMN "public_started_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "runtime_deployment" ADD COLUMN "public_confirmed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "runtime_deployment" ADD COLUMN "public_warned_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "runtime_deployment" ADD CONSTRAINT "runtime_public_check" CHECK (
    ("runtime_deployment"."public_started_at" is null and "runtime_deployment"."public_confirmed_at" is null and "runtime_deployment"."public_warned_at" is null)
    or ("runtime_deployment"."public_started_at" is not null and "runtime_deployment"."status" in ('SUCCEEDED','ROLLED_BACK')
      and ("runtime_deployment"."public_confirmed_at" is null or "runtime_deployment"."public_confirmed_at" >= "runtime_deployment"."public_started_at")
      and ("runtime_deployment"."public_warned_at" is null or "runtime_deployment"."public_warned_at" >= "runtime_deployment"."public_started_at" + interval '30 seconds'))
  );
--> statement-breakpoint
-- Serialize web writes with the deployment pointer and its status. A statement
-- entering after handoff must fail even if the gateway admitted its request.
CREATE FUNCTION arena_guard_web_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE web_id text := current_setting('arena.web_id', true);
BEGIN
  IF nullif(web_id, '') IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM runtime_state s
    JOIN runtime_deployment d ON d.request_id = s.request_id
    JOIN runtime_signal w ON w.role = 'web' AND w.generation = d.generation
    WHERE s.id = 1 AND w.instance_id = web_id::uuid AND w.stopped_at IS NULL
      AND (d.status = 'DRAINING' OR d.completed_at IS NOT NULL)
      AND (d.public_started_at IS NULL OR d.public_confirmed_at IS NOT NULL)
      AND w.version = CASE WHEN d.status = 'SUCCEEDED' THEN d.target_version ELSE d.previous_version END
    FOR SHARE OF s, d NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inactive web writer' USING ERRCODE = '55000'; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
DO $$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY[
    'user','player_profile','collection_ownership','collection_equipment','point_ledger',
    'session','account','verification','bets','bet_receipts','race_entries','races',
    'achievement_activity','achievement_progress','achievement_completion','achievement_notification',
    'achievement_featured','achievement_reaction','achievement_first_completion','achievement_transition',
    'marquee_state','marquee_order','marquee_review','marquee_review_call','marquee_review_join',
    'operation_collection','admin_action'
  ] LOOP
    EXECUTE format('CREATE TRIGGER arena_guard_web_write BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION arena_guard_web_write()', rel);
  END LOOP;
END $$;
