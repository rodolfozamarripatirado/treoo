CREATE TYPE "treoo"."candidate_stage" AS ENUM('applied', 'interview', 'demo_class', 'offer', 'hired', 'rejected');--> statement-breakpoint
CREATE TYPE "treoo"."pay_unit" AS ENUM('hour', 'class', 'month');--> statement-breakpoint
CREATE TYPE "treoo"."staff_status" AS ENUM('active', 'on_leave', 'ended');--> statement-breakpoint
CREATE TYPE "treoo"."teacher_attendance_status" AS ENUM('present', 'late', 'absent');--> statement-breakpoint
CREATE TABLE "treoo"."candidate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"stage" "treoo"."candidate_stage" DEFAULT 'applied' NOT NULL,
	"english_level" text,
	"certifications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"experience_years" integer,
	"notes" text,
	"hired_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treoo"."payroll_adjustment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"month" text NOT NULL,
	"label" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_adjustment_not_zero" CHECK ("treoo"."payroll_adjustment"."amount_cents" <> 0)
);
--> statement-breakpoint
CREATE TABLE "treoo"."payroll_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"month" text NOT NULL,
	"currency" text NOT NULL,
	"lines" jsonb NOT NULL,
	"total_cents" integer NOT NULL,
	"approved_by" uuid NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_attendance" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"academy_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"status" "treoo"."teacher_attendance_status" NOT NULL,
	"minutes" integer,
	"note" text,
	"recorded_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_attendance_minutes_range" CHECK ("treoo"."teacher_attendance"."minutes" IS NULL OR "treoo"."teacher_attendance"."minutes" between 0 and 1440)
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"rating" integer NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_feedback_rating_range" CHECK ("treoo"."teacher_feedback"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_observation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"observer_id" uuid NOT NULL,
	"group_id" uuid,
	"observed_on" date NOT NULL,
	"scores" jsonb NOT NULL,
	"strengths" text,
	"next_steps" text,
	"shared_with_teacher" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_pay_rate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"unit" "treoo"."pay_unit" NOT NULL,
	"amount_cents" integer NOT NULL,
	"effective_from" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_pay_rate_positive" CHECK ("treoo"."teacher_pay_rate"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_profile" (
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" "treoo"."staff_status" DEFAULT 'active' NOT NULL,
	"hired_on" date,
	"ended_on" date,
	"phone" text,
	"english_level" text,
	"certifications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"experience_years" integer,
	"specialties" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_profile_academy_id_user_id_pk" PRIMARY KEY("academy_id","user_id"),
	CONSTRAINT "teacher_profile_experience_range" CHECK ("treoo"."teacher_profile"."experience_years" IS NULL OR "treoo"."teacher_profile"."experience_years" between 0 and 70),
	CONSTRAINT "teacher_profile_dates" CHECK ("treoo"."teacher_profile"."ended_on" IS NULL OR "treoo"."teacher_profile"."hired_on" IS NULL OR "treoo"."teacher_profile"."ended_on" >= "treoo"."teacher_profile"."hired_on")
);
--> statement-breakpoint
CREATE TABLE "treoo"."teacher_work_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"worked_on" date NOT NULL,
	"minutes" integer NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_work_entry_minutes_range" CHECK ("treoo"."teacher_work_entry"."minutes" between 1 and 1440)
);
--> statement-breakpoint
ALTER TABLE "treoo"."academy" ADD COLUMN "currency" text DEFAULT 'EUR' NOT NULL;--> statement-breakpoint
ALTER TABLE "treoo"."candidate" ADD CONSTRAINT "candidate_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."candidate" ADD CONSTRAINT "candidate_hired_user_id_app_user_id_fk" FOREIGN KEY ("hired_user_id") REFERENCES "treoo"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."payroll_adjustment" ADD CONSTRAINT "payroll_adjustment_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."payroll_adjustment" ADD CONSTRAINT "payroll_adjustment_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."payroll_run" ADD CONSTRAINT "payroll_run_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."payroll_run" ADD CONSTRAINT "payroll_run_approved_by_app_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_attendance" ADD CONSTRAINT "teacher_attendance_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_attendance" ADD CONSTRAINT "teacher_attendance_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_attendance" ADD CONSTRAINT "teacher_attendance_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_attendance" ADD CONSTRAINT "teacher_attendance_recorded_by_app_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_feedback" ADD CONSTRAINT "teacher_feedback_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_feedback" ADD CONSTRAINT "teacher_feedback_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_feedback" ADD CONSTRAINT "teacher_feedback_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_feedback" ADD CONSTRAINT "teacher_feedback_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_observation" ADD CONSTRAINT "teacher_observation_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_observation" ADD CONSTRAINT "teacher_observation_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_observation" ADD CONSTRAINT "teacher_observation_observer_id_app_user_id_fk" FOREIGN KEY ("observer_id") REFERENCES "treoo"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_observation" ADD CONSTRAINT "teacher_observation_group_id_student_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "treoo"."student_group"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_pay_rate" ADD CONSTRAINT "teacher_pay_rate_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_pay_rate" ADD CONSTRAINT "teacher_pay_rate_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_profile" ADD CONSTRAINT "teacher_profile_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_profile" ADD CONSTRAINT "teacher_profile_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_work_entry" ADD CONSTRAINT "teacher_work_entry_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."teacher_work_entry" ADD CONSTRAINT "teacher_work_entry_teacher_id_app_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_stage_idx" ON "treoo"."candidate" USING btree ("academy_id","stage");--> statement-breakpoint
CREATE INDEX "payroll_adjustment_month_idx" ON "treoo"."payroll_adjustment" USING btree ("academy_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_run_month_uq" ON "treoo"."payroll_run" USING btree ("academy_id","month");--> statement-breakpoint
CREATE INDEX "teacher_attendance_teacher_idx" ON "treoo"."teacher_attendance" USING btree ("academy_id","teacher_id");--> statement-breakpoint
CREATE UNIQUE INDEX "teacher_feedback_once_uq" ON "treoo"."teacher_feedback" USING btree ("session_id","student_id");--> statement-breakpoint
CREATE INDEX "teacher_feedback_teacher_idx" ON "treoo"."teacher_feedback" USING btree ("academy_id","teacher_id");--> statement-breakpoint
CREATE INDEX "teacher_observation_teacher_idx" ON "treoo"."teacher_observation" USING btree ("academy_id","teacher_id","observed_on");--> statement-breakpoint
CREATE UNIQUE INDEX "teacher_pay_rate_from_uq" ON "treoo"."teacher_pay_rate" USING btree ("academy_id","teacher_id","effective_from");--> statement-breakpoint
CREATE INDEX "teacher_work_entry_idx" ON "treoo"."teacher_work_entry" USING btree ("academy_id","worked_on");