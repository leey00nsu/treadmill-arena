CREATE TABLE "achievement_first_completion" (
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"completed_at" timestamp (3) with time zone NOT NULL,
	"activity_id" bigint NOT NULL,
	"version" integer NOT NULL,
	CONSTRAINT "achievement_first_completion_user_id_achievement_id_pk" PRIMARY KEY("user_id","achievement_id")
);
--> statement-breakpoint
CREATE TABLE "achievement_transition" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"activity_id" bigint,
	"action_id" uuid,
	CONSTRAINT "achievement_transition_action_id_unique" UNIQUE("action_id"),
	CONSTRAINT "achievement_transition_source" CHECK (
    ("achievement_transition"."enabled" and "achievement_transition"."activity_id" is not null)
    or (not "achievement_transition"."enabled" and "achievement_transition"."activity_id" is null and "achievement_transition"."action_id" is not null)
  )
);
--> statement-breakpoint
CREATE TABLE "admin_action" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"before_points" integer,
	"after_points" integer,
	"ledger_id" bigint,
	"achievement_id" text,
	"before_enabled" boolean,
	"after_enabled" boolean,
	CONSTRAINT "admin_action_ledger_id_unique" UNIQUE("ledger_id"),
	CONSTRAINT "admin_action_fields" CHECK (
    "admin_action"."reason" ~ '[^[:space:]]' and (
      ("admin_action"."kind" = 'POINTS' and "admin_action"."ledger_id" is not null
        and "admin_action"."before_points" is not null and "admin_action"."after_points" is not null
        and "admin_action"."before_points" >= 0 and "admin_action"."after_points" >= 0 and "admin_action"."before_points" <> "admin_action"."after_points"
        and "admin_action"."achievement_id" is null and "admin_action"."before_enabled" is null and "admin_action"."after_enabled" is null)
      or ("admin_action"."kind" = 'ACHIEVEMENT' and "admin_action"."ledger_id" is null
        and "admin_action"."before_points" is null and "admin_action"."after_points" is null and "admin_action"."achievement_id" is not null
        and "admin_action"."before_enabled" is not null and "admin_action"."after_enabled" is not null and "admin_action"."before_enabled" <> "admin_action"."after_enabled")
    )
  )
);
--> statement-breakpoint
CREATE TABLE "operation_collection" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"started_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "operation_collection_singleton" CHECK ("operation_collection"."id")
);
--> statement-breakpoint
CREATE TABLE "operation_event" (
	"source_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"user_id" text,
	"race_id" uuid,
	"occurred_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "operation_event_fields" CHECK (
    ("operation_event"."user_id" is not null) = ("operation_event"."kind" in ('LOGIN','NICKNAME_CHANGED'))
    and ("operation_event"."race_id" is not null) = ("operation_event"."kind" = 'PREPARATION_FAILED')
    and "operation_event"."count" > 0 and (
      ("operation_event"."kind" in ('LOGIN','NICKNAME_CHANGED') and "operation_event"."code" = 'SUCCESS')
      or ("operation_event"."kind" in ('SERVER_STARTED','LOG_RECOVERED') and "operation_event"."code" in ('WEB','RUNNER'))
      or ("operation_event"."kind" = 'PREPARATION_FAILED' and "operation_event"."code" in ('ATTEMPT_1','ATTEMPT_2','TIMEOUT_1','TIMEOUT_2'))
      or ("operation_event"."kind" in ('DB_RETRY','DB_RECOVERED')
        and "operation_event"."code" in ('RACE','SETTLEMENT','ACHIEVEMENTS','SPECTATORS','MARQUEE','RETENTION'))
    )
  )
);
--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "betting_closed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "started_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "achievement_first_completion" ADD CONSTRAINT "achievement_first_completion_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_first_completion" ADD CONSTRAINT "achievement_first_completion_activity_id_achievement_activity_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."achievement_activity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_transition" ADD CONSTRAINT "achievement_transition_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_transition" ADD CONSTRAINT "achievement_transition_activity_id_achievement_activity_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."achievement_activity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_transition" ADD CONSTRAINT "achievement_transition_action_id_admin_action_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."admin_action"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_action" ADD CONSTRAINT "admin_action_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_action" ADD CONSTRAINT "admin_action_target_id_user_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_action" ADD CONSTRAINT "admin_action_ledger_id_point_ledger_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."point_ledger"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_event" ADD CONSTRAINT "operation_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_event" ADD CONSTRAINT "operation_event_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_transition_source_unique" ON "achievement_transition" USING btree ("user_id","achievement_id","activity_id");--> statement-breakpoint
CREATE INDEX "achievement_transition_time_idx" ON "achievement_transition" USING btree ("occurred_at","id");--> statement-breakpoint
CREATE INDEX "achievement_transition_user_idx" ON "achievement_transition" USING btree ("user_id","achievement_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_action_request_unique" ON "admin_action" USING btree ("actor_id","request_id");--> statement-breakpoint
CREATE INDEX "admin_action_time_idx" ON "admin_action" USING btree ("occurred_at","id");--> statement-breakpoint
CREATE INDEX "admin_action_target_idx" ON "admin_action" USING btree ("target_id","occurred_at");--> statement-breakpoint
CREATE INDEX "operation_event_time_idx" ON "operation_event" USING btree ("occurred_at","source_id");--> statement-breakpoint
CREATE INDEX "operation_event_user_idx" ON "operation_event" USING btree ("user_id","occurred_at") WHERE "operation_event"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "operation_event_race_idx" ON "operation_event" USING btree ("race_id","occurred_at") WHERE "operation_event"."race_id" is not null;--> statement-breakpoint
CREATE INDEX "point_ledger_created_idx" ON "point_ledger" USING btree ("created_at","id");
--> statement-breakpoint
INSERT INTO operation_collection DEFAULT VALUES;
--> statement-breakpoint
-- Login is the session INSERT, not a provider callback or a session read.
-- A fresh event UUID keeps the session id and token out of the log.
CREATE FUNCTION record_session_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO operation_event (kind, code, user_id, occurred_at)
  VALUES ('LOGIN', 'SUCCESS', NEW.user_id, NEW.created_at AT TIME ZONE 'UTC');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER session_issued AFTER INSERT ON "session"
FOR EACH ROW EXECUTE FUNCTION record_session_issue();
--> statement-breakpoint
INSERT INTO achievement_first_completion (user_id, achievement_id, activity_id, version, completed_at)
SELECT user_id, achievement_id, activity_id, version, completed_at FROM achievement_completion;
--> statement-breakpoint
INSERT INTO achievement_transition (user_id, achievement_id, enabled, activity_id, occurred_at)
SELECT user_id, achievement_id, true, activity_id, completed_at FROM achievement_completion;
--> statement-breakpoint
-- Only committed new completions produce ON events. OFF removes the current row
-- but leaves the original date, activity and all transitions intact.
CREATE FUNCTION record_achievement_on() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source achievement_activity%ROWTYPE;
BEGIN
  SELECT * INTO STRICT source FROM achievement_activity WHERE id = NEW.activity_id AND user_id = NEW.user_id;
  INSERT INTO achievement_first_completion (user_id, achievement_id, activity_id, version, completed_at)
  VALUES (NEW.user_id, NEW.achievement_id, NEW.activity_id, NEW.version, NEW.completed_at)
  ON CONFLICT (user_id, achievement_id) DO NOTHING;

  INSERT INTO achievement_transition (user_id, achievement_id, enabled, activity_id, occurred_at, action_id)
  VALUES (NEW.user_id, NEW.achievement_id, true, NEW.activity_id,
          CASE WHEN FOUND THEN NEW.completed_at ELSE source.occurred_at END,
          CASE WHEN source.kind = 'admin' THEN source.source_id::uuid END);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER achievement_enabled AFTER INSERT ON achievement_completion
FOR EACH ROW EXECUTE FUNCTION record_achievement_on();
