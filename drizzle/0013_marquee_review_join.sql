CREATE TABLE "marquee_review_join" (
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	CONSTRAINT "marquee_review_join_user_id_request_id_pk" PRIMARY KEY("user_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "marquee_review_join" ADD CONSTRAINT "marquee_review_join_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marquee_review_join" ADD CONSTRAINT "marquee_review_join_call_id_marquee_review_call_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."marquee_review_call"("id") ON DELETE cascade ON UPDATE no action;