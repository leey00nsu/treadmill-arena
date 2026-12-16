CREATE TABLE "race_preparations" (
	"race_id" uuid PRIMARY KEY NOT NULL,
	"input_hash" text NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"token" uuid,
	"expires_at" timestamp (3) with time zone,
	"payload" text,
	"checksum" text,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "race_preparations_attempt_check" CHECK (
    "race_preparations"."attempt" between 0 and 2 and ("race_preparations"."token" is null or
      ("race_preparations"."attempt" > 0 and "race_preparations"."expires_at" is not null and "race_preparations"."completed_at" is null))
  ),
	CONSTRAINT "race_preparations_payload_check" CHECK (
    ("race_preparations"."completed_at" is null) = ("race_preparations"."payload" is null)
    and ("race_preparations"."completed_at" is null) = ("race_preparations"."checksum" is null)
    and octet_length("race_preparations"."payload") between 1 and 33554432
    and ("race_preparations"."completed_at" is null or ("race_preparations"."expires_at" is not null and "race_preparations"."completed_at" <= "race_preparations"."expires_at"))
  )
);
--> statement-breakpoint
ALTER TABLE "races" DROP CONSTRAINT "races_attempt_check";--> statement-breakpoint
ALTER TABLE "races" ADD COLUMN "private_preparation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "race_preparations" ADD CONSTRAINT "race_preparations_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "races" ADD CONSTRAINT "races_attempt_check" CHECK (
      ("races"."attempt" = 0 and "races"."attempt_expires_at" is null and "races"."status" in ('BETTING', 'CANCELLED'))
      or ("races"."attempt" in (1, 2) and "races"."status" <> 'BETTING' and "races"."attempt_expires_at" is not null
        and "races"."attempt_expires_at" = "races"."betting_ends_at" +
          case when "races"."private_preparation" then interval '2 seconds'
            when "races"."attempt" = 1 then interval '4 seconds' else interval '14 seconds' end)
    );--> statement-breakpoint
CREATE FUNCTION keep_race_preparation_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Race preparation policy is fixed at scheduling';
END;
$$;--> statement-breakpoint
CREATE TRIGGER races_preparation_policy_immutable
  BEFORE UPDATE OF private_preparation ON races
  FOR EACH ROW WHEN (OLD.private_preparation IS DISTINCT FROM NEW.private_preparation)
  EXECUTE FUNCTION keep_race_preparation_policy();
