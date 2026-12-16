CREATE TABLE "retention_status" (
	"job" text PRIMARY KEY NOT NULL,
	"attempted_at" timestamp (3) with time zone NOT NULL,
	"succeeded_at" timestamp (3) with time zone,
	"failed_at" timestamp (3) with time zone,
	"processed" integer NOT NULL,
	"failures" integer NOT NULL,
	"measured_at" timestamp (3) with time zone,
	"metrics" jsonb,
	CONSTRAINT "retention_status_check" CHECK (
    "retention_status"."job" in ('races', 'replays') and "retention_status"."processed" >= 0 and "retention_status"."failures" >= 0
    and ("retention_status"."measured_at" is null) = ("retention_status"."metrics" is null)
  )
);
--> statement-breakpoint
ALTER TABLE "races" DROP CONSTRAINT "races_publication_check";--> statement-breakpoint
ALTER TABLE "races" DROP CONSTRAINT "races_outcome_check";--> statement-breakpoint
ALTER TABLE "race_entries" ALTER COLUMN "collider_data" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "race_entries" ADD COLUMN "compacted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "compacted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "archived_end_tick" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "races_detail_state_unique" ON "races" USING btree ("id","compacted");--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_detail_fk" FOREIGN KEY ("race_id","compacted") REFERENCES "public"."races"("id","compacted") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY IMMEDIATE;--> statement-breakpoint
CREATE INDEX "achievement_activity_pending_source_idx" ON "achievement_activity" USING btree ("source_id") WHERE "achievement_activity"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "achievement_reaction_race_idx" ON "achievement_reaction" USING btree ("race_id");--> statement-breakpoint
CREATE INDEX "races_retention_idx" ON "races" USING btree ("round_number") WHERE not "races"."compacted";--> statement-breakpoint
CREATE INDEX "races_replay_dir_idx" ON "races" USING btree (split_part("replay_url", '/', -2));--> statement-breakpoint
CREATE INDEX "races_falls_dir_idx" ON "races" USING btree (split_part("falls_url", '/', -2));--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_detail_check" CHECK (
      "race_entries"."compacted" = ("race_entries"."collider_data" is null)
      and (not "race_entries"."compacted" or coalesce(
        jsonb_typeof("race_entries"."snapshot"->'name') = 'string' and length("race_entries"."snapshot"->>'name') > 0
        and "race_entries"."snapshot" - 'name' = '{}'::jsonb, false))
    );--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_detail_check" CHECK (
      case when "races"."compacted" then
        "races"."status" in ('FINISHED', 'CANCELLED') and "races"."prepared_result" is null
        and "races"."strong_collisions" is null and "races"."announcer_plan" is null
        and ("races"."status" = 'FINISHED') = ("races"."archived_end_tick" is not null)
        and ("races"."archived_end_tick" is null or "races"."archived_end_tick" between 1 and
          case when "races"."track_config"->>'version' = '3' then 10800 else 5400 end)
      else "races"."archived_end_tick" is null end
    );--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_publication_check" CHECK (
      case when "races"."published_at" is null then
        "races"."status" in ('BETTING', 'LOCKED', 'CANCELLED') and "races"."race_starts_at" is null
        and "races"."race_ends_at" is null and "races"."replay_url" is null and "races"."falls_url" is null and "races"."prepared_result" is null
      else
        "races"."status" in ('LOCKED', 'RACING', 'FINISHED') and "races"."published_at" between "races"."betting_ends_at" and "races"."attempt_expires_at"
        and "races"."race_starts_at" is not null and "races"."race_ends_at" is not null
        and case when "races"."fixed_start" then "races"."race_starts_at" = "races"."betting_ends_at" + interval '4 seconds'
          else "races"."race_starts_at" = "races"."published_at" + interval '3500 milliseconds'
            or "races"."race_starts_at" = greatest("races"."betting_ends_at" + interval '3 seconds', "races"."published_at" + interval '1 second')
        end
        and "races"."race_ends_at" > "races"."race_starts_at" and "races"."race_ends_at" <= "races"."race_starts_at" +
          case when "races"."track_config"->>'version' = '3' then interval '120 seconds' else interval '70 seconds' end
        and "races"."replay_url" is not null and "races"."falls_url" is not null and ("races"."compacted" or "races"."prepared_result" is not null)
      end
    );--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_outcome_check" CHECK (
      ("races"."status" = 'FINISHED') = ("races"."finished_at" is not null)
      and "races"."result_rule" in ('RANKED', 'VOID_ALL_OUT')
      and ("races"."status" = 'FINISHED' and "races"."result_reason" is null) = ("races"."winner_racer_id" is not null)
      and ("races"."result_reason" is null or (
        "races"."result_reason" = 'ALL_OUT' and "races"."status" = 'FINISHED' and "races"."result_rule" = 'VOID_ALL_OUT'
      ))
      and case when not "races"."compacted" and "races"."status" = 'FINISHED' and "races"."result_rule" = 'VOID_ALL_OUT' then
        coalesce(jsonb_array_length("races"."prepared_result"->'racerIds') >= 2
          and ("races"."result_reason" is not null) = (jsonb_array_length("races"."prepared_result"->'eliminations')
            = jsonb_array_length("races"."prepared_result"->'racerIds')), false)
      else true end
      and ("races"."finished_at" is null or "races"."finished_at" = "races"."race_ends_at")
      and ("races"."status" = 'CANCELLED') = ("races"."cancelled_at" is not null)
      and ("races"."status" = 'CANCELLED') = ("races"."cancel_reason" is not null)
      and "races"."cancel_reason" in ('PREPARATION_FAILED', 'PREPARATION_TIMEOUT')
    );
