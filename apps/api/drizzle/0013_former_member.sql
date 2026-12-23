CREATE TABLE "treoo"."former_member" (
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "treoo"."role" NOT NULL,
	"group_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"removed_by" uuid,
	"removed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "former_member_academy_id_user_id_pk" PRIMARY KEY("academy_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "treoo"."former_member" ADD CONSTRAINT "former_member_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."former_member" ADD CONSTRAINT "former_member_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."former_member" ADD CONSTRAINT "former_member_removed_by_app_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "treoo"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "former_member_user_idx" ON "treoo"."former_member" USING btree ("user_id");