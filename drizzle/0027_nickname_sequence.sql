CREATE TABLE "nickname_issuance" (
	"stem" text NOT NULL,
	"number" bigint NOT NULL,
	CONSTRAINT "nickname_issuance_stem_number_pk" PRIMARY KEY("stem","number"),
	CONSTRAINT "nickname_issuance_positive" CHECK ("nickname_issuance"."number" > 0)
);

--> statement-breakpoint
CREATE TRIGGER arena_guard_web_write BEFORE INSERT OR UPDATE OR DELETE ON nickname_issuance
  FOR EACH STATEMENT EXECUTE FUNCTION arena_guard_web_write();
--> statement-breakpoint
-- Match only the reviewed combinations in src/shared/nickname/policy.ts.
CREATE FUNCTION arena_alias_stem(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT substring($1 FROM
    '^((?:용감한|다정한|재빠른|신나는|즐거운|당당한|씩씩한|행복한|든든한|명랑한|똑똑한|힘찬|멋진|귀여운|활기찬|졸린)'
    '(?:수달|토끼|다람쥐|고양이|호랑이|여우|펭귄|돌고래|소나무|장미|단풍|동백|대나무|개나리|라일락|민들레))'
    '#(?:[0-9]{3}|[1-9][0-9]{3,})$')
$$;
--> statement-breakpoint
-- Hold off profile writes from the backfill through trigger installation.
LOCK TABLE player_profile IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
INSERT INTO nickname_issuance (stem, number)
SELECT arena_alias_stem(nickname), split_part(nickname, '#', 2)::bigint
FROM player_profile
WHERE arena_alias_stem(nickname) IS NOT NULL AND split_part(nickname, '#', 2) <> '000'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE FUNCTION arena_assign_alias() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  alias_stem text := arena_alias_stem(NEW.nickname);
  next_number bigint;
BEGIN
  IF alias_stem IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.nickname IS DISTINCT FROM OLD.nickname THEN
      RAISE EXCEPTION 'Automatic aliases are assigned only at profile creation' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  -- Ignore the candidate suffix, including random numbers sent by older writers.
  -- Read in a separate statement so a waiter sees the previous writer's commit.
  PERFORM pg_advisory_xact_lock(1734439527, hashtext(alias_stem));

  -- The first position that differs from its number is the first gap.
  SELECT coalesce(min(position) FILTER (WHERE number <> position), count(*) + 1)
  INTO next_number
  FROM (
    SELECT number, row_number() OVER (ORDER BY number) AS position
    FROM nickname_issuance WHERE stem = alias_stem
  ) AS issued;

  NEW.nickname := alias_stem || '#' || CASE WHEN next_number < 1000
    THEN lpad(next_number::text, 3, '0') ELSE next_number::text END;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER arena_assign_alias BEFORE INSERT OR UPDATE OF nickname ON player_profile
  FOR EACH ROW EXECUTE FUNCTION arena_assign_alias();
--> statement-breakpoint
-- INSERT ... ON CONFLICT DO NOTHING skips this trigger for a losing first read.
CREATE FUNCTION arena_record_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO nickname_issuance (stem, number)
  VALUES (split_part(NEW.nickname, '#', 1), split_part(NEW.nickname, '#', 2)::bigint);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER arena_record_alias AFTER INSERT ON player_profile
  FOR EACH ROW WHEN (arena_alias_stem(NEW.nickname) IS NOT NULL)
  EXECUTE FUNCTION arena_record_alias();
