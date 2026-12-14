CREATE TABLE "runtime_deployment" (
	"request_id" text PRIMARY KEY NOT NULL,
	"generation" integer NOT NULL,
	"previous_version" text,
	"target_version" text NOT NULL,
	"status" text NOT NULL,
	"requested_at" timestamp (3) with time zone NOT NULL,
	"deadline_at" timestamp (3) with time zone,
	"switching_at" timestamp (3) with time zone,
	"rollback_at" timestamp (3) with time zone,
	"rollback_reason" text,
	"failed_at" timestamp (3) with time zone,
	"reason" text,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "runtime_deployment_generation_unique" UNIQUE("generation"),
	CONSTRAINT "runtime_identity_check" CHECK (
    "runtime_deployment"."generation" > 0 and length("runtime_deployment"."request_id") between 1 and 128
    and length("runtime_deployment"."target_version") between 1 and 128
    and "runtime_deployment"."target_version" is distinct from "runtime_deployment"."previous_version"
    and ("runtime_deployment"."previous_version" is null) = ("runtime_deployment"."deadline_at" is null)
  ),
	CONSTRAINT "runtime_status_check" CHECK (
    "runtime_deployment"."status" in ('DRAINING','SWITCHING','ROLLING_BACK','FAILED','CANCELLED','EXPIRED','SUCCEEDED','ROLLED_BACK')
    and ("runtime_deployment"."completed_at" is not null) = ("runtime_deployment"."status" in ('CANCELLED','EXPIRED','SUCCEEDED','ROLLED_BACK'))
    and ("runtime_deployment"."switching_at" is null) = ("runtime_deployment"."status" in ('DRAINING','CANCELLED','EXPIRED'))
    and ("runtime_deployment"."switching_at" is not null or "runtime_deployment"."deadline_at" is not null)
    and ("runtime_deployment"."rollback_at" is null or "runtime_deployment"."previous_version" is not null)
    and ("runtime_deployment"."rollback_at" is null) = ("runtime_deployment"."rollback_reason" is null)
    and ("runtime_deployment"."status" not in ('ROLLING_BACK','ROLLED_BACK') or "runtime_deployment"."rollback_at" is not null)
    and ("runtime_deployment"."status" <> 'FAILED' or "runtime_deployment"."failed_at" is not null)
  )
);
--> statement-breakpoint
CREATE TABLE "runtime_signal" (
	"role" text PRIMARY KEY NOT NULL,
	"instance_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"version" text NOT NULL,
	"started_at" timestamp (3) with time zone NOT NULL,
	"seen_at" timestamp (3) with time zone NOT NULL,
	"ready_at" timestamp (3) with time zone,
	"stopped_at" timestamp (3) with time zone,
	CONSTRAINT "runtime_signal_check" CHECK (
    "runtime_signal"."role" in ('web','runner') and "runtime_signal"."generation" >= 0 and length("runtime_signal"."version") between 1 and 128
    and "runtime_signal"."started_at" <= "runtime_signal"."seen_at" and "runtime_signal"."ready_at" between "runtime_signal"."started_at" and "runtime_signal"."seen_at"
  )
);
--> statement-breakpoint
CREATE TABLE "runtime_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"request_id" text,
	CONSTRAINT "runtime_singleton_check" CHECK ("runtime_state"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "runtime_state" ADD CONSTRAINT "runtime_state_request_id_runtime_deployment_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."runtime_deployment"("request_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "runtime_state" ("id") VALUES (1);
