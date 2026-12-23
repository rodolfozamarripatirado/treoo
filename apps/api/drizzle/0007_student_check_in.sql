CREATE TABLE "treoo"."attendance_checkin" (
	"academy_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"result" text NOT NULL,
	"suggested" "treoo"."attendance_status" NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_checkin_session_id_student_id_pk" PRIMARY KEY("session_id","student_id"),
	CONSTRAINT "attendance_checkin_result" CHECK ("treoo"."attendance_checkin"."result" in ('at_school', 'unverified'))
);
--> statement-breakpoint
ALTER TABLE "treoo"."site" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "treoo"."site" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "treoo"."site" ADD COLUMN "check_in_radius_m" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE "treoo"."attendance_checkin" ADD CONSTRAINT "attendance_checkin_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."attendance_checkin" ADD CONSTRAINT "attendance_checkin_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."attendance_checkin" ADD CONSTRAINT "attendance_checkin_student_id_app_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;