ALTER TABLE "treoo"."practice_item" ADD COLUMN "source_key" text;--> statement-breakpoint
ALTER TABLE "treoo"."practice_session" ADD COLUMN "daily_on" date;--> statement-breakpoint
ALTER TABLE "treoo"."practice_session" ADD COLUMN "total" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "practice_session_daily_uq" ON "treoo"."practice_session" USING btree ("student_id","daily_on");