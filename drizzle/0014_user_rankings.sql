ALTER TABLE "achievement_reaction" ADD COLUMN "broadcast_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "player_profile" ADD COLUMN "rankings_public" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "achievement_completion_rankings_idx" ON "achievement_completion" USING btree ("completed_at","user_id");--> statement-breakpoint
CREATE INDEX "achievement_reaction_free_idx" ON "achievement_reaction" USING btree ("accepted_at","user_id") WHERE not "achievement_reaction"."golden";--> statement-breakpoint
CREATE INDEX "achievement_reaction_broadcast_idx" ON "achievement_reaction" USING btree ("broadcast_at","user_id") WHERE "achievement_reaction"."golden" and "achievement_reaction"."broadcast_at" is not null;--> statement-breakpoint
CREATE INDEX "bets_rankings_idx" ON "bets" USING btree ("settled_at","user_id") WHERE "bets"."status" in ('WON', 'LOST');--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD CONSTRAINT "achievement_reaction_broadcast_check" CHECK ("achievement_reaction"."golden" or "achievement_reaction"."broadcast_at" is null);