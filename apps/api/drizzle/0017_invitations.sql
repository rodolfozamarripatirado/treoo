CREATE TABLE "treoo"."invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "treoo"."role" NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"candidate_id" uuid,
	"hired_on" date,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitation_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "treoo"."app_user" ADD COLUMN "password_own" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "treoo"."invitation" ADD CONSTRAINT "invitation_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."invitation" ADD CONSTRAINT "invitation_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."invitation" ADD CONSTRAINT "invitation_invited_by_app_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "treoo"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."invitation" ADD CONSTRAINT "invitation_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "treoo"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_person_uq" ON "treoo"."invitation" USING btree ("academy_id","user_id");--> statement-breakpoint
CREATE INDEX "invitation_user_idx" ON "treoo"."invitation" USING btree ("user_id");