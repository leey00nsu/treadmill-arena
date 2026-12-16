ALTER TABLE "races" DROP CONSTRAINT "races_publication_check";--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "fixed_start" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_fixed_start_check" CHECK (not "races"."fixed_start" or "races"."private_preparation");--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_publication_check" CHECK (
      case when "races"."published_at" is null then
        "races"."status" in ('BETTING', 'LOCKED', 'CANCELLED') and "races"."race_starts_at" is null
        and "races"."race_ends_at" is null and "races"."replay_url" is null and "races"."falls_url" is null and "races"."prepared_result" is null
      else
        "races"."status" in ('LOCKED', 'RACING', 'FINISHED') and "races"."published_at" between "races"."betting_ends_at" and "races"."attempt_expires_at"
        and "races"."race_starts_at" is not null and "races"."race_ends_at" is not null
        and case when "races"."fixed_start" then "races"."race_starts_at" = "races"."betting_ends_at" + interval '4 seconds'
          else "races"."race_starts_at" = "races"."published_at" + interval '3500 milliseconds'
            or "races"."race_starts_at" = greatest("races"."betting_ends_at" + interval '3 seconds', "races"."published_at" + interval '1 second')
        end
        and "races"."race_ends_at" > "races"."race_starts_at" and "races"."race_ends_at" <= "races"."race_starts_at" +
          case when "races"."track_config"->>'version' = '3' then interval '120 seconds' else interval '70 seconds' end
        and "races"."replay_url" is not null and "races"."falls_url" is not null and "races"."prepared_result" is not null
      end
    );--> statement-breakpoint
CREATE FUNCTION keep_race_start_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Race start policy is fixed at scheduling';
END;
$$;--> statement-breakpoint
CREATE TRIGGER races_start_policy_immutable
  BEFORE UPDATE OF fixed_start ON races
  FOR EACH ROW WHEN (OLD.fixed_start IS DISTINCT FROM NEW.fixed_start)
  EXECUTE FUNCTION keep_race_start_policy();
