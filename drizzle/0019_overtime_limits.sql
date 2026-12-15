ALTER TABLE "achievement_reaction" DROP CONSTRAINT "achievement_reaction_check";--> statement-breakpoint
ALTER TABLE "race_entries" DROP CONSTRAINT "race_entries_result_check";--> statement-breakpoint
ALTER TABLE "races" DROP CONSTRAINT "races_publication_check";--> statement-breakpoint
ALTER TABLE "achievement_reaction" ADD CONSTRAINT "achievement_reaction_check" CHECK ("achievement_reaction"."kind" in ('cheer', 'boo') and "achievement_reaction"."viewing_ms" between 0 and 120000);--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_result_check" CHECK (
      "race_entries"."final_rank" between 1 and 10 and ("race_entries"."eliminated_at_tick" is null) = ("race_entries"."eliminated_at_ms" is null)
      and ("race_entries"."eliminated_at_tick" is null or (
        "race_entries"."final_rank" is not null and "race_entries"."eliminated_at_tick" between 1 and 10800 and "race_entries"."eliminated_at_ms" between 1 and 120000
      ))
    );--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_publication_check" CHECK (
      case when "races"."published_at" is null then
        "races"."status" in ('BETTING', 'LOCKED', 'CANCELLED') and "races"."race_starts_at" is null
        and "races"."race_ends_at" is null and "races"."replay_url" is null and "races"."falls_url" is null and "races"."prepared_result" is null
      else
        "races"."status" in ('LOCKED', 'RACING', 'FINISHED') and "races"."published_at" between "races"."betting_ends_at" and "races"."attempt_expires_at"
        and "races"."race_starts_at" is not null and "races"."race_ends_at" is not null
        and "races"."race_starts_at" = greatest("races"."betting_ends_at" + interval '3 seconds', "races"."published_at" + interval '1 second')
        and "races"."race_ends_at" > "races"."race_starts_at" and "races"."race_ends_at" <= "races"."race_starts_at" +
          case when "races"."track_config"->>'version' = '3' then interval '120 seconds' else interval '70 seconds' end
        and "races"."replay_url" is not null and "races"."falls_url" is not null and "races"."prepared_result" is not null
      end
    );