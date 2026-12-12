ALTER TABLE "props" RENAME TO "racers";--> statement-breakpoint
ALTER TABLE "race_entries" RENAME COLUMN "prop_id" TO "racer_id";--> statement-breakpoint
ALTER TABLE "races" RENAME COLUMN "winner_prop_id" TO "winner_racer_id";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_pkey" TO "racers_pkey";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_name_check" TO "racers_name_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_status_check" TO "racers_status_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_archetype_check" TO "racers_archetype_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_mass_check" TO "racers_mass_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_friction_check" TO "racers_friction_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_restitution_check" TO "racers_restitution_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_rolling_score_check" TO "racers_rolling_score_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_stability_score_check" TO "racers_stability_score_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_record_check" TO "racers_record_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_collider_data_check" TO "racers_collider_data_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_ready_check" TO "racers_ready_check";--> statement-breakpoint
ALTER TABLE "racers" RENAME CONSTRAINT "props_creator_id_user_id_fk" TO "racers_creator_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "race_entries" RENAME CONSTRAINT "race_entries_prop_id_props_id_fk" TO "race_entries_racer_id_racers_id_fk";--> statement-breakpoint
ALTER TABLE "races" RENAME CONSTRAINT "races_winner_prop_id_props_id_fk" TO "races_winner_racer_id_racers_id_fk";--> statement-breakpoint
ALTER INDEX "props_normalized_name_unique" RENAME TO "racers_normalized_name_unique";--> statement-breakpoint
ALTER INDEX "race_entries_prop_unique" RENAME TO "race_entries_racer_unique";--> statement-breakpoint
ALTER INDEX "race_entries_prop_idx" RENAME TO "race_entries_racer_idx";
--> statement-breakpoint
-- Only rewrite local asset paths. An external URL can also contain /props/base/.
UPDATE racers
SET glb_url = regexp_replace(glb_url, '^/props/base/', '/racers/base/'),
    thumbnail_url = regexp_replace(thumbnail_url, '^/props/base/', '/racers/base/')
WHERE glb_url LIKE '/props/base/%' OR thumbnail_url LIKE '/props/base/%';
--> statement-breakpoint
UPDATE race_entries
SET snapshot = jsonb_set(snapshot, '{glbUrl}',
    to_jsonb(regexp_replace(snapshot->>'glbUrl', '^/props/base/', '/racers/base/')))
WHERE snapshot->>'glbUrl' LIKE '/props/base/%';
--> statement-breakpoint
UPDATE race_entries
SET snapshot = jsonb_set(snapshot, '{thumbnailUrl}',
    to_jsonb(regexp_replace(snapshot->>'thumbnailUrl', '^/props/base/', '/racers/base/')))
WHERE snapshot->>'thumbnailUrl' LIKE '/props/base/%';
--> statement-breakpoint
-- Preserve unknown fields and array order, including empty arrays and the original samples.
DO $migration$
DECLARE
  race_row record;
  result jsonb;
  field_name text;
  items jsonb;
  has_conflict boolean;
BEGIN
  FOR race_row IN SELECT id, prepared_result FROM races WHERE prepared_result IS NOT NULL LOOP
    result := race_row.prepared_result;
    IF result ? 'propIds' THEN
      IF result ? 'racerIds' AND result->'racerIds' <> result->'propIds' THEN
        RAISE EXCEPTION 'Conflicting racer IDs in race %', race_row.id;
      END IF;
      result := (result - 'propIds') || jsonb_build_object('racerIds', result->'propIds');
    END IF;

    FOREACH field_name IN ARRAY ARRAY['rankings', 'eliminations', 'falls'] LOOP
      SELECT jsonb_agg(
        CASE WHEN item ? 'propId'
          THEN (item - 'propId') || jsonb_build_object('racerId', item->'propId')
          ELSE item END ORDER BY ord
      ), bool_or(item ? 'propId' AND item ? 'racerId' AND item->'propId' <> item->'racerId')
      INTO items, has_conflict
      FROM jsonb_array_elements(result->field_name) WITH ORDINALITY AS entries(item, ord);

      IF has_conflict THEN
        RAISE EXCEPTION 'Conflicting racer ID in race % field %', race_row.id, field_name;
      END IF;
      IF items IS NOT NULL THEN
        result := jsonb_set(result, ARRAY[field_name], items);
      END IF;
    END LOOP;
    UPDATE races SET prepared_result = result WHERE id = race_row.id;
  END LOOP;
END;
$migration$;
