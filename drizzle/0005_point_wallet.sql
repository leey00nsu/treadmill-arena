CREATE TABLE "point_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"reference_id" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "point_ledger_amount_check" CHECK ("point_ledger"."amount" <> 0),
	CONSTRAINT "point_ledger_balance_check" CHECK ("point_ledger"."balance_after" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "points" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_daily_claim_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "point_ledger_transaction_unique" ON "point_ledger" USING btree ("user_id","type","reference_id");--> statement-breakpoint
CREATE INDEX "point_ledger_user_id_idx" ON "point_ledger" USING btree ("user_id","id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_points_check" CHECK ("user"."points" >= 0);
--> statement-breakpoint
-- Drizzle does not model statement triggers. Corrections require a new entry.
CREATE FUNCTION reject_point_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'point_ledger is append-only' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER point_ledger_immutable
BEFORE UPDATE OR DELETE OR TRUNCATE ON "point_ledger"
FOR EACH STATEMENT EXECUTE FUNCTION reject_point_ledger_mutation();
