CREATE TABLE "treoo"."practice_answer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"answer" jsonb NOT NULL,
	"score" double precision NOT NULL,
	"feedback" text,
	"strengths" jsonb,
	"weaknesses" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treoo"."practice_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"stage" text NOT NULL,
	"cefr" text NOT NULL,
	"type" "treoo"."exercise_type" NOT NULL,
	"skill" text NOT NULL,
	"prompt" text NOT NULL,
	"options" jsonb,
	"correct_answer" jsonb,
	"model_answer" text,
	"explanation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treoo"."practice_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"origin" text DEFAULT 'mock' NOT NULL,
	"summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "practice_topic_not_blank" CHECK (length(btrim("treoo"."practice_session"."topic")) > 0)
);
--> statement-breakpoint
ALTER TABLE "treoo"."practice_answer" ADD CONSTRAINT "practice_answer_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_answer" ADD CONSTRAINT "practice_answer_session_id_practice_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."practice_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_answer" ADD CONSTRAINT "practice_answer_item_id_practice_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "treoo"."practice_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_answer" ADD CONSTRAINT "practice_answer_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_item" ADD CONSTRAINT "practice_item_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_item" ADD CONSTRAINT "practice_item_session_id_practice_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."practice_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_session" ADD CONSTRAINT "practice_session_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."practice_session" ADD CONSTRAINT "practice_session_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "practice_answer_item_student_uq" ON "treoo"."practice_answer" USING btree ("item_id","student_id");--> statement-breakpoint
CREATE INDEX "practice_answer_student_idx" ON "treoo"."practice_answer" USING btree ("academy_id","student_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "practice_item_session_position_uq" ON "treoo"."practice_item" USING btree ("session_id","position");--> statement-breakpoint
CREATE INDEX "practice_item_session_idx" ON "treoo"."practice_item" USING btree ("academy_id","session_id");--> statement-breakpoint
CREATE INDEX "practice_session_student_idx" ON "treoo"."practice_session" USING btree ("academy_id","student_id","created_at");