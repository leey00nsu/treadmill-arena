ALTER TABLE "achievement_reaction" ADD COLUMN "golden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD COLUMN "phrase" text;--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_reaction_golden_unique" ON "achievement_reaction" USING btree ("user_id","race_id") WHERE "achievement_reaction"."golden";--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD CONSTRAINT "achievement_reaction_golden_check" CHECK (
      (not "achievement_reaction"."golden" and "achievement_reaction"."phrase" is null) or
      ("achievement_reaction"."golden" and "achievement_reaction"."kind" = 'cheer' and "achievement_reaction"."phrase" is not null
        and "achievement_reaction"."phrase" in ('WIN', 'HOLD_ON', 'PUSH', 'ALL_IN'))
    );