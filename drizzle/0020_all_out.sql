ALTER TABLE "race_entries" DROP CONSTRAINT "race_entries_result_check";--> statement-breakpoint
ALTER TABLE "races" DROP CONSTRAINT "races_outcome_check";--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "result_rule" text DEFAULT 'RANKED' NOT NULL;--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "result_reason" text;--> statement-breakpoint
ALTER TABLE "race_entries" ADD CONSTRAINT "race_entries_result_check" CHECK (
      ("race_entries"."final_rank" is null or "race_entries"."final_rank" between 1 and 10) and ("race_entries"."eliminated_at_tick" is null) = ("race_entries"."eliminated_at_ms" is null)
      and ("race_entries"."eliminated_at_tick" is null or (
        "race_entries"."eliminated_at_tick" between 1 and 10800 and "race_entries"."eliminated_at_ms" between 1 and 120000
      ))
    );--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_outcome_check" CHECK (
      ("races"."status" = 'FINISHED') = ("races"."finished_at" is not null)
      and "races"."result_rule" in ('RANKED', 'VOID_ALL_OUT')
      and ("races"."status" = 'FINISHED' and "races"."result_reason" is null) = ("races"."winner_racer_id" is not null)
      and ("races"."result_reason" is null or (
        "races"."result_reason" = 'ALL_OUT' and "races"."status" = 'FINISHED' and "races"."result_rule" = 'VOID_ALL_OUT'
      ))
      and case when "races"."status" = 'FINISHED' and "races"."result_rule" = 'VOID_ALL_OUT' then
        coalesce(jsonb_array_length("races"."prepared_result"->'racerIds') >= 2
          and ("races"."result_reason" is not null) = (jsonb_array_length("races"."prepared_result"->'eliminations')
            = jsonb_array_length("races"."prepared_result"->'racerIds')), false)
      else true end
      and ("races"."finished_at" is null or "races"."finished_at" = "races"."race_ends_at")
      and ("races"."status" = 'CANCELLED') = ("races"."cancelled_at" is not null)
      and ("races"."status" = 'CANCELLED') = ("races"."cancel_reason" is not null)
      and "races"."cancel_reason" in ('PREPARATION_FAILED', 'PREPARATION_TIMEOUT')
    );--> statement-breakpoint
CREATE FUNCTION keep_race_result_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Race result rule is fixed at scheduling';
END;
$$;--> statement-breakpoint
CREATE TRIGGER races_result_rule_immutable
  BEFORE UPDATE OF result_rule ON races
  FOR EACH ROW WHEN (OLD.result_rule IS DISTINCT FROM NEW.result_rule)
  EXECUTE FUNCTION keep_race_result_rule();
