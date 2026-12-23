CREATE TABLE "treoo"."catch_up_plan" (
	"academy_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catch_up_plan_student_id_group_id_pk" PRIMARY KEY("student_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "treoo"."catch_up_plan" ADD CONSTRAINT "catch_up_plan_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."catch_up_plan" ADD CONSTRAINT "catch_up_plan_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."catch_up_plan" ADD CONSTRAINT "catch_up_plan_group_id_student_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "treoo"."student_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."catch_up_plan" ADD CONSTRAINT "catch_up_plan_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catch_up_plan_academy_idx" ON "treoo"."catch_up_plan" USING btree ("academy_id","student_id");