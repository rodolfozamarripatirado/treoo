CREATE TABLE "treoo"."class_live" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"academy_id" uuid NOT NULL,
	"board" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"board_version" integer DEFAULT 0 NOT NULL,
	"timer_ends_at" timestamp with time zone,
	"timer_left_ms" integer,
	"teams" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "treoo"."class_live" ADD CONSTRAINT "class_live_session_id_class_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "treoo"."class_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."class_live" ADD CONSTRAINT "class_live_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_live_academy_idx" ON "treoo"."class_live" USING btree ("academy_id","updated_at");