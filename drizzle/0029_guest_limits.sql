CREATE TABLE "guest_ip_issue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ip_hash" text NOT NULL,
	"issued_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marquee_review_call" ADD COLUMN "guest" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "guest_ip_issue_window_idx" ON "guest_ip_issue" USING btree ("ip_hash","issued_at");--> statement-breakpoint
CREATE INDEX "guest_ip_issue_expiry_idx" ON "guest_ip_issue" USING btree ("issued_at");
--> statement-breakpoint
CREATE TRIGGER arena_guard_web_write BEFORE INSERT OR UPDATE OR DELETE ON guest_ip_issue
  FOR EACH STATEMENT EXECUTE FUNCTION arena_guard_web_write();
--> statement-breakpoint
UPDATE marquee_review_call c SET guest = true
  FROM "user" u WHERE c.user_id = u.id AND u.guest_state <> 'member' AND c.browser_hash IS NOT NULL;
