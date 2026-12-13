CREATE TABLE "achievement_activity" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"source_id" text NOT NULL,
	"version" integer NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"payload" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp (3) with time zone,
	"processed_at" timestamp (3) with time zone,
	CONSTRAINT "achievement_activity_state_check" CHECK (
      ("achievement_activity"."processed_at" is null) = ("achievement_activity"."payload" is not null)
      and "achievement_activity"."attempts" >= 0 and length("achievement_activity"."source_id") > 0
    )
);
--> statement-breakpoint
CREATE TABLE "achievement_completion" (
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"activity_id" bigint NOT NULL,
	"version" integer NOT NULL,
	"completed_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "achievement_completion_user_id_achievement_id_pk" PRIMARY KEY("user_id","achievement_id")
);
--> statement-breakpoint
CREATE TABLE "achievement_featured" (
	"user_id" text NOT NULL,
	"slot" integer NOT NULL,
	"achievement_id" text NOT NULL,
	CONSTRAINT "achievement_featured_user_id_slot_pk" PRIMARY KEY("user_id","slot"),
	CONSTRAINT "achievement_featured_slot_check" CHECK ("achievement_featured"."slot" between 1 and 3)
);
--> statement-breakpoint
CREATE TABLE "achievement_notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"claim_token" uuid,
	"claimed_at" timestamp (3) with time zone,
	"acknowledged_at" timestamp (3) with time zone,
	CONSTRAINT "achievement_notification_claim_check" CHECK (
      ("achievement_notification"."claim_token" is null) = ("achievement_notification"."claimed_at" is null)
      and ("achievement_notification"."acknowledged_at" is null or "achievement_notification"."claimed_at" is not null)
    )
);
--> statement-breakpoint
CREATE TABLE "achievement_progress" (
	"user_id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"state" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "achievement_reaction" (
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"race_id" uuid NOT NULL,
	"racer_id" text NOT NULL,
	"kind" text NOT NULL,
	"viewing_ms" integer NOT NULL,
	"accepted_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"processed_at" timestamp (3) with time zone,
	CONSTRAINT "achievement_reaction_user_id_request_id_pk" PRIMARY KEY("user_id","request_id"),
	CONSTRAINT "achievement_reaction_check" CHECK ("achievement_reaction"."kind" in ('cheer', 'boo') and "achievement_reaction"."viewing_ms" between 0 and 70000)
);
--> statement-breakpoint
CREATE TABLE "achievement_view" (
	"user_id" text NOT NULL,
	"race_id" uuid NOT NULL,
	"intervals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"processed_at" timestamp (3) with time zone,
	CONSTRAINT "achievement_view_user_id_race_id_pk" PRIMARY KEY("user_id","race_id")
);
--> statement-breakpoint
CREATE TABLE "achievement_view_session" (
	"user_id" text NOT NULL,
	"race_id" uuid NOT NULL,
	"proof_hash" text NOT NULL,
	"sequence" integer NOT NULL,
	"last_reported_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"last_viewing_ms" integer NOT NULL,
	"closed_at" timestamp (3) with time zone,
	CONSTRAINT "achievement_view_session_user_id_race_id_proof_hash_pk" PRIMARY KEY("user_id","race_id","proof_hash"),
	CONSTRAINT "achievement_view_session_check" CHECK ("achievement_view_session"."last_viewing_ms" between 0 and 70000 and "achievement_view_session"."sequence" >= 0)
);
--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "first_equipment" jsonb;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "strong_collisions" jsonb;--> statement-breakpoint
ALTER TABLE "achievement_activity" ADD CONSTRAINT "achievement_activity_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_completion" ADD CONSTRAINT "achievement_completion_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_completion" ADD CONSTRAINT "achievement_completion_activity_id_achievement_activity_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."achievement_activity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_featured" ADD CONSTRAINT "achievement_featured_completion_fk" FOREIGN KEY ("user_id","achievement_id") REFERENCES "public"."achievement_completion"("user_id","achievement_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_notification" ADD CONSTRAINT "achievement_notification_completion_fk" FOREIGN KEY ("user_id","achievement_id") REFERENCES "public"."achievement_completion"("user_id","achievement_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_progress" ADD CONSTRAINT "achievement_progress_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD CONSTRAINT "achievement_reaction_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD CONSTRAINT "achievement_reaction_entry_fk" FOREIGN KEY ("race_id","racer_id") REFERENCES "public"."race_entries"("race_id","racer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_view" ADD CONSTRAINT "achievement_view_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_view" ADD CONSTRAINT "achievement_view_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_view_session" ADD CONSTRAINT "achievement_view_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_view_session" ADD CONSTRAINT "achievement_view_session_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_activity_source_unique" ON "achievement_activity" USING btree ("user_id","kind","source_id");--> statement-breakpoint
CREATE INDEX "achievement_activity_pending_idx" ON "achievement_activity" USING btree ("user_id","id") WHERE "achievement_activity"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "achievement_completion_achievement_idx" ON "achievement_completion" USING btree ("achievement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_featured_unique" ON "achievement_featured" USING btree ("user_id","achievement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_notification_unique" ON "achievement_notification" USING btree ("user_id","achievement_id");--> statement-breakpoint
CREATE INDEX "achievement_notification_pending_idx" ON "achievement_notification" USING btree ("user_id","created_at") WHERE "achievement_notification"."acknowledged_at" is null;--> statement-breakpoint
CREATE INDEX "achievement_reaction_cooldown_idx" ON "achievement_reaction" USING btree ("user_id","accepted_at");--> statement-breakpoint
CREATE INDEX "achievement_reaction_pending_idx" ON "achievement_reaction" USING btree ("race_id","user_id") WHERE "achievement_reaction"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "achievement_view_pending_idx" ON "achievement_view" USING btree ("race_id","user_id") WHERE "achievement_view"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "achievement_view_session_expiry_idx" ON "achievement_view_session" USING btree ("last_reported_at");