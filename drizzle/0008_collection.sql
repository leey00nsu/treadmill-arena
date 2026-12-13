CREATE TABLE "collection_equipment" (
	"user_id" text PRIMARY KEY NOT NULL,
	"avatar" text DEFAULT 'default' NOT NULL,
	"title" text
);
--> statement-breakpoint
CREATE TABLE "collection_ownership" (
	"user_id" text NOT NULL,
	"item_id" text NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "collection_ownership_user_id_item_id_pk" PRIMARY KEY("user_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "collection_equipment" ADD CONSTRAINT "collection_equipment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_ownership" ADD CONSTRAINT "collection_ownership_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;