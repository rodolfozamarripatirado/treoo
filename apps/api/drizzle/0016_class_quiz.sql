CREATE TABLE "treoo"."class_quiz" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"questions" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"phase" text DEFAULT 'question' NOT NULL,
	"origin" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_quiz_phase" CHECK ("treoo"."class_quiz"."phase" in ('question', 'answer', 'done'))
);
--> statement-breakpoint
CREATE TABLE "treoo"."class_quiz_answer" (
	"academy_id" uuid NOT NULL,
	"quiz_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"choice" integer NOT NULL,
	CONSTRAINT "class_quiz_answer_quiz_id_student_id_position_pk" PRIMARY KEY("quiz_id","student_id","position")
);
--> statement-breakpoint
ALTER TABLE "treoo"."class_quiz" ADD CONSTRAINT "class_quiz_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."class_quiz" ADD CONSTRAINT "class_quiz_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."class_quiz_answer" ADD CONSTRAINT "class_quiz_answer_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."class_quiz_answer" ADD CONSTRAINT "class_quiz_answer_quiz_id_class_quiz_id_fk" FOREIGN KEY ("quiz_id") REFERENCES "treoo"."class_quiz"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."class_quiz_answer" ADD CONSTRAINT "class_quiz_answer_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_quiz_session_idx" ON "treoo"."class_quiz" USING btree ("academy_id","session_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "class_quiz_running_uq" ON "treoo"."class_quiz" USING btree ("session_id") WHERE "treoo"."class_quiz"."phase" <> 'done';