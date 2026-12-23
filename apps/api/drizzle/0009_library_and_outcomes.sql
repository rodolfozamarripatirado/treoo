CREATE TABLE "treoo"."material_group" (
	"academy_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"used_on" date NOT NULL,
	"shared" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "material_group_material_id_group_id_pk" PRIMARY KEY("material_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "treoo"."student_outcome" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"group_id" uuid,
	"session_id" uuid,
	"state" text NOT NULL,
	"evidence" text NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "student_outcome_state" CHECK ("treoo"."student_outcome"."state" in ('reached', 'practising', 'not_started')),
	CONSTRAINT "student_outcome_evidence_not_blank" CHECK (length(btrim("treoo"."student_outcome"."evidence")) > 0)
);
--> statement-breakpoint
ALTER TABLE "treoo"."material" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "treoo"."material_group" ADD CONSTRAINT "material_group_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."material_group" ADD CONSTRAINT "material_group_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "treoo"."material"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."material_group" ADD CONSTRAINT "material_group_group_id_student_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "treoo"."student_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_topic_id_curriculum_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "treoo"."curriculum_topic"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_group_id_student_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "treoo"."student_group"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."student_outcome" ADD CONSTRAINT "student_outcome_recorded_by_app_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "material_group_group_idx" ON "treoo"."material_group" USING btree ("academy_id","group_id");--> statement-breakpoint
CREATE INDEX "student_outcome_latest_idx" ON "treoo"."student_outcome" USING btree ("academy_id","student_id","topic_id","recorded_at");