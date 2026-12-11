CREATE TABLE "props" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"creator_id" text,
	"status" text NOT NULL,
	"archetype" text,
	"glb_url" text,
	"thumbnail_url" text,
	"collider_data" jsonb,
	"mass" double precision,
	"friction" double precision,
	"restitution" double precision,
	"rolling_score" integer,
	"stability_score" integer,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"total_races" integer DEFAULT 0 NOT NULL,
	"total_wins" integer DEFAULT 0 NOT NULL,
	"priority_queue" boolean DEFAULT false NOT NULL,
	CONSTRAINT "props_name_check" CHECK (
      "props"."name" ~ '[^[:space:]]' and "props"."normalized_name" ~ '[^[:space:]]'
    ),
	CONSTRAINT "props_status_check" CHECK ("props"."status" in ('GENERATING', 'READY', 'FAILED')),
	CONSTRAINT "props_archetype_check" CHECK ("props"."archetype" in ('CYLINDER', 'ROUND', 'BOX', 'IRREGULAR')),
	CONSTRAINT "props_mass_check" CHECK ("props"."mass" > 0 and "props"."mass" < 'Infinity'::double precision),
	CONSTRAINT "props_friction_check" CHECK ("props"."friction" >= 0 and "props"."friction" < 'Infinity'::double precision),
	CONSTRAINT "props_restitution_check" CHECK ("props"."restitution" between 0 and 1),
	CONSTRAINT "props_rolling_score_check" CHECK ("props"."rolling_score" between 0 and 100),
	CONSTRAINT "props_stability_score_check" CHECK ("props"."stability_score" between 0 and 100),
	CONSTRAINT "props_record_check" CHECK ("props"."total_wins" >= 0 and "props"."total_races" >= "props"."total_wins"),
	CONSTRAINT "props_collider_data_check" CHECK (
      case
        when "props"."collider_data" is null then true
        when jsonb_typeof("props"."collider_data") = 'object'
          and "props"."collider_data"->'version' = '1'::jsonb
          and jsonb_typeof("props"."collider_data"->'points') = 'array'
        then jsonb_array_length("props"."collider_data"->'points') >= 12
          and jsonb_array_length("props"."collider_data"->'points') % 3 = 0
          and not jsonb_path_exists("props"."collider_data"->'points', 'strict $[*] ? (@.type() != "number")')
        else false
      end
    ),
	CONSTRAINT "props_ready_check" CHECK (
      "props"."status" <> 'READY' or (
        coalesce("props"."glb_url", '') ~ '[^[:space:]]'
        and coalesce("props"."thumbnail_url", '') ~ '[^[:space:]]'
        and "props"."collider_data" is not null
        and "props"."archetype" is not null
        and "props"."mass" is not null and "props"."friction" is not null and "props"."restitution" is not null
        and "props"."rolling_score" is not null and "props"."stability_score" is not null
      )
    )
);
--> statement-breakpoint
ALTER TABLE "props" ADD CONSTRAINT "props_creator_id_user_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "props_normalized_name_unique" ON "props" USING btree ("normalized_name");