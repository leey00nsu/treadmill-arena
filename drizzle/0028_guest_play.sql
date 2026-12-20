CREATE TABLE "guest_flow" (
	"session_id" text PRIMARY KEY NOT NULL,
	"state_hash" text NOT NULL,
	"phase" text NOT NULL,
	"confirmation_id" uuid,
	"member_id" text,
	"subject" text,
	"email" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "guest_flow_state_hash_unique" UNIQUE("state_hash")
);
--> statement-breakpoint
CREATE TABLE "guest_issue" (
	"browser_hash" text PRIMARY KEY NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marquee_review_call" ADD COLUMN "browser_hash" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "guest_state" text DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "guest_last_active_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "guest_return_hash" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "guest_browser_hash" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "guest_request_hash" text;--> statement-breakpoint
ALTER TABLE "guest_flow" ADD CONSTRAINT "guest_flow_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_flow" ADD CONSTRAINT "guest_flow_member_id_user_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_flow_expiry_idx" ON "guest_flow" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "guest_issue_time_idx" ON "guest_issue" USING btree ("issued_at");--> statement-breakpoint
CREATE INDEX "marquee_calls_by_browser" ON "marquee_review_call" USING btree ("browser_hash","called_at");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_return_unique" ON "user" USING btree ("guest_return_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_browser_unique" ON "user" USING btree ("guest_browser_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_request_unique" ON "user" USING btree ("guest_request_hash");--> statement-breakpoint
CREATE INDEX "guest_expiry_idx" ON "user" USING btree ("guest_last_active_at") WHERE "user"."guest_last_active_at" is not null;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "guest_state_check" CHECK (
      "user"."guest_state" in ('member', 'active', 'held', 'expired')
      and ("user"."guest_state" = 'member' or ("user"."role" = 'user' and not "user"."email_verified"))
      and ("user"."guest_state" = 'held') = ("user"."guest_return_hash" is not null)
      and ("user"."guest_state" in ('active','held')) = ("user"."guest_last_active_at" is not null)
    );
--> statement-breakpoint
CREATE TRIGGER arena_guard_web_write BEFORE INSERT OR UPDATE OR DELETE ON guest_flow
  FOR EACH STATEMENT EXECUTE FUNCTION arena_guard_web_write();
--> statement-breakpoint
CREATE TRIGGER arena_guard_web_write BEFORE INSERT OR UPDATE OR DELETE ON guest_issue
  FOR EACH STATEMENT EXECUTE FUNCTION arena_guard_web_write();
