CREATE TABLE "treoo"."ai_usage" (
	"day" date NOT NULL,
	"scope" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_day_scope_pk" PRIMARY KEY("day","scope")
);
