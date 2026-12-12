CREATE TABLE "race_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"race_id" uuid NOT NULL,
	"prop_id" text NOT NULL,
	"lane_index" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"collider_data" jsonb NOT NULL,
	"seed_pool" integer DEFAULT 5 NOT NULL,
	"user_bet_pool" integer DEFAULT 0 NOT NULL,
	"final_rank" integer,
	"eliminated_at_tick" integer,
	"eliminated_at_ms" integer,
	CONSTRAINT "race_entries_lane_check" CHECK ("race_entries"."lane_index" between 0 and 9 and "race_entries"."seed_pool" >= 0 and "race_entries"."user_bet_pool" >= 0),
	CONSTRAINT "race_entries_result_check" CHECK (
      "race_entries"."final_rank" between 1 and 10 and ("race_entries"."eliminated_at_tick" is null) = ("race_entries"."eliminated_at_ms" is null)
      and ("race_entries"."eliminated_at_tick" is null or (
        "race_entries"."final_rank" is not null and "race_entries"."eliminated_at_tick" between 1 and 5400 and "race_entries"."eliminated_at_ms" between 1 and 70000
      ))
    )
);
--> statement-breakpoint
CREATE TABLE "races" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_number" bigserial NOT NULL,
	"status" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"track_condition" text NOT NULL,
	"track_config" jsonb NOT NULL,
	"seed" bigint NOT NULL,
	"total_bet_pool" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"betting_ends_at" timestamp (3) with time zone NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"attempt_expires_at" timestamp (3) with time zone,
	"published_at" timestamp (3) with time zone,
	"race_starts_at" timestamp (3) with time zone,
	"race_ends_at" timestamp (3) with time zone,
	"replay_url" text,
	"falls_url" text,
	"prepared_result" jsonb,
	"winner_prop_id" text,
	"finished_at" timestamp (3) with time zone,
	"cancelled_at" timestamp (3) with time zone,
	"cancel_reason" text,
	CONSTRAINT "races_round_number_unique" UNIQUE("round_number"),
	CONSTRAINT "races_round_check" CHECK (
      "races"."status" in ('BETTING', 'LOCKED', 'RACING', 'FINISHED', 'CANCELLED')
      and "races"."track_condition" in ('STANDARD', 'STEEP_INCLINE', 'HIGH_SPEED', 'BRAWL', 'SLIPPERY')
      and "races"."seed" between 0 and 4294967295 and "races"."total_bet_pool" >= 0
      and "races"."betting_ends_at" = "races"."created_at" + interval '60 seconds'
    ),
	CONSTRAINT "races_attempt_check" CHECK (
      ("races"."attempt" = 0 and "races"."attempt_expires_at" is null and "races"."status" in ('BETTING', 'CANCELLED'))
      or ("races"."attempt" in (1, 2) and "races"."status" <> 'BETTING' and "races"."attempt_expires_at" is not null
        and "races"."attempt_expires_at" = "races"."betting_ends_at" +
          case when "races"."attempt" = 1 then interval '4 seconds' else interval '14 seconds' end)
    ),
	CONSTRAINT "races_publication_check" CHECK (
      case when "races"."published_at" is null then
        "races"."status" in ('BETTING', 'LOCKED', 'CANCELLED') and "races"."race_starts_at" is null
        and "races"."race_ends_at" is null and "races"."replay_url" is null and "races"."falls_url" is null and "races"."prepared_result" is null
      else
        "races"."status" in ('LOCKED', 'RACING', 'FINISHED') and "races"."published_at" between "races"."betting_ends_at" and "races"."attempt_expires_at"
        and "races"."race_starts_at" is not null and "races"."race_ends_at" is not null
        and "races"."race_starts_at" = greatest("races"."betting_ends_at" + interval '3 seconds', "races"."published_at" + interval '1 second')
        and "races"."race_ends_at" > "races"."race_starts_at" and "races"."race_ends_at" <= "races"."race_starts_at" + interval '70 seconds'
        and "races"."replay_url" is not null and "races"."falls_url" is not null and "races"."prepared_result" is not null
      end
    ),
	CONSTRAINT "races_outcome_check" CHECK (
      ("races"."status" = 'FINISHED') = ("races"."finished_at" is not null)
      and ("races"."status" = 'FINISHED') = ("races"."winner_prop_id" is not null)
      and ("races"."finished_at" is null or "races"."finished_at" = "races"."race_ends_at")
      and ("races"."status" = 'CANCELLED') = ("races"."cancelled_at" is not null)
      and ("races"."status" = 'CANCELLED') = ("races"."cancel_reason" is not null)
      and "races"."cancel_reason" in ('PREPARATION_FAILED', 'PREPARATION_TIMEOUT')
    )
);
--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_prop_id_props_id_fk" FOREIGN KEY ("prop_id") REFERENCES "public"."props"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_winner_prop_id_props_id_fk" FOREIGN KEY ("winner_prop_id") REFERENCES "public"."props"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "race_entries_prop_unique" ON "race_entries" USING btree ("race_id","prop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "race_entries_lane_unique" ON "race_entries" USING btree ("race_id","lane_index");--> statement-breakpoint
CREATE UNIQUE INDEX "race_entries_rank_unique" ON "race_entries" USING btree ("race_id","final_rank");--> statement-breakpoint
CREATE INDEX "race_entries_prop_idx" ON "race_entries" USING btree ("prop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "races_one_active" ON "races" USING btree ((1)) WHERE "races"."status" in ('BETTING', 'LOCKED', 'RACING');