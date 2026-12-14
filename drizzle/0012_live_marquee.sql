CREATE TABLE "marquee_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigserial NOT NULL,
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"nickname" text NOT NULL,
	"title" text,
	"message" text NOT NULL,
	"price" integer NOT NULL,
	"status" text NOT NULL,
	"accepted_at" timestamp (3) with time zone NOT NULL,
	"started_at" timestamp (3) with time zone,
	"completed_at" timestamp (3) with time zone,
	"cancelled_at" timestamp (3) with time zone,
	CONSTRAINT "marquee_order_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "marquee_purchase_check" CHECK ("marquee_order"."price" = 30 and length(trim("marquee_order"."message")) > 0),
	CONSTRAINT "marquee_status_check" CHECK (
    "marquee_order"."status" in ('WAITING','ACTIVE','COMPLETED','CANCELLED')
    and ("marquee_order"."started_at" is not null) = ("marquee_order"."status" in ('ACTIVE','COMPLETED'))
    and ("marquee_order"."completed_at" is not null) = ("marquee_order"."status" = 'COMPLETED')
    and ("marquee_order"."cancelled_at" is not null) = ("marquee_order"."status" = 'CANCELLED')
    and "marquee_order"."started_at" >= "marquee_order"."accepted_at" and "marquee_order"."completed_at" >= "marquee_order"."started_at"
    and "marquee_order"."cancelled_at" >= "marquee_order"."accepted_at"
  )
);
--> statement-breakpoint
CREATE TABLE "marquee_review" (
	"user_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"model" text NOT NULL,
	"policy" text NOT NULL,
	"call_id" uuid NOT NULL,
	"lease_until" timestamp (3) with time zone,
	"approved_until" timestamp (3) with time zone,
	CONSTRAINT "marquee_review_user_id_fingerprint_model_policy_pk" PRIMARY KEY("user_id","fingerprint","model","policy"),
	CONSTRAINT "marquee_review_phase" CHECK (("marquee_review"."lease_until" is null) <> ("marquee_review"."approved_until" is null))
);
--> statement-breakpoint
CREATE TABLE "marquee_review_call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"model" text NOT NULL,
	"policy" text NOT NULL,
	"request_id" uuid NOT NULL,
	"called_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"outcome" text
);
--> statement-breakpoint
CREATE TABLE "marquee_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"observed_at" timestamp (3) with time zone,
	"checkpoint_at" timestamp (3) with time zone,
	"workers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"remaining_ms" integer,
	CONSTRAINT "marquee_singleton" CHECK ("marquee_state"."id" = 1),
	CONSTRAINT "marquee_remaining_check" CHECK ("marquee_state"."remaining_ms" between 1 and 30000)
);
--> statement-breakpoint
ALTER TABLE "marquee_order" ADD CONSTRAINT "marquee_order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marquee_review" ADD CONSTRAINT "marquee_review_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marquee_review" ADD CONSTRAINT "marquee_review_call_id_marquee_review_call_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."marquee_review_call"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marquee_review_call" ADD CONSTRAINT "marquee_review_call_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marquee_request_unique" ON "marquee_order" USING btree ("user_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "marquee_one_active" ON "marquee_order" USING btree ("status") WHERE "marquee_order"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "marquee_queue_idx" ON "marquee_order" USING btree ("sequence") WHERE "marquee_order"."status" = 'WAITING';--> statement-breakpoint
CREATE INDEX "marquee_owner_idx" ON "marquee_order" USING btree ("user_id","sequence");--> statement-breakpoint
CREATE INDEX "marquee_calls_by_account" ON "marquee_review_call" USING btree ("user_id","called_at");--> statement-breakpoint
CREATE UNIQUE INDEX "marquee_call_request_unique" ON "marquee_review_call" USING btree ("user_id","request_id");
--> statement-breakpoint
INSERT INTO "marquee_state" ("id") VALUES (1);
