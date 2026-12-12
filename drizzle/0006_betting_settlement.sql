CREATE TABLE "bet_receipts" (
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"race_id" uuid NOT NULL,
	"racer_id" text NOT NULL,
	"all_in" boolean NOT NULL,
	"amount" integer NOT NULL,
	"accepted_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "bet_receipts_user_id_request_id_pk" PRIMARY KEY("user_id","request_id"),
	CONSTRAINT "bet_receipts_amount_check" CHECK (
      "bet_receipts"."amount" between 1 and 2147483647 / 3 and ("bet_receipts"."all_in" or "bet_receipts"."amount" in (1, 5, 10))
    )
);
--> statement-breakpoint
CREATE TABLE "bets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"race_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"payout" integer,
	"settled_at" timestamp (3) with time zone,
	CONSTRAINT "bets_amount_check" CHECK ("bets"."amount" between 1 and 2147483647 / 3),
	CONSTRAINT "bets_settlement_check" CHECK (
      case when "bets"."status" = 'PENDING' then "bets"."payout" is null and "bets"."settled_at" is null
      else "bets"."payout" is not null and "bets"."settled_at" is not null and (
        ("bets"."status" = 'WON' and "bets"."payout" > "bets"."amount" and "bets"."payout" <= "bets"."amount"::bigint * 3)
        or ("bets"."status" in ('DRAW', 'REFUNDED') and "bets"."payout" = "bets"."amount")
        or ("bets"."status" = 'LOST' and "bets"."payout" = 0)
      ) end
    )
);
--> statement-breakpoint
ALTER TABLE "race_entries" ALTER COLUMN "seed_pool" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "reserved_payout" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "bet_wins" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "bet_losses" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "current_streak" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "max_win_streak" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Both composite foreign keys require their unique indexes before ALTER TABLE.
CREATE UNIQUE INDEX "bets_user_race_unique" ON "bets" USING btree ("user_id","race_id");--> statement-breakpoint
CREATE UNIQUE INDEX "race_entries_race_id_unique" ON "race_entries" USING btree ("race_id","id");--> statement-breakpoint
ALTER TABLE "bet_receipts" ADD CONSTRAINT "bet_receipts_bet_fk" FOREIGN KEY ("user_id","race_id") REFERENCES "public"."bets"("user_id","race_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bets" ADD CONSTRAINT "bets_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bets" ADD CONSTRAINT "bets_race_entry_fk" FOREIGN KEY ("race_id","entry_id") REFERENCES "public"."race_entries"("race_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bets_race_idx" ON "bets" USING btree ("race_id");--> statement-breakpoint
CREATE INDEX "bets_pending_idx" ON "bets" USING btree ("user_id","race_id") WHERE "bets"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_reserved_payout_check" CHECK (
      "user"."reserved_payout" between 0 and 2147483647::bigint - "user"."points"
    );--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_bet_record_check" CHECK (
      "user"."bet_losses" >= 0 and "user"."max_win_streak" between 0 and "user"."bet_wins"
      and "user"."current_streak" between -"user"."bet_losses"::bigint and "user"."max_win_streak"
    );
