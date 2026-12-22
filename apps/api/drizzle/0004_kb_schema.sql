CREATE SCHEMA "kb";
--> statement-breakpoint
CREATE TABLE "kb"."collocations" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "collocations_code_prefix" CHECK (code LIKE 'COL-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."concepts" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "concepts_code_prefix" CHECK (code LIKE 'CON-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."contexts" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "contexts_code_prefix" CHECK (code LIKE 'CTX-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."error_patterns" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "error_patterns_code_prefix" CHECK (code LIKE 'ERR-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."examples" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "examples_code_prefix" CHECK (code LIKE 'EXM-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."expressions" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "expressions_code_prefix" CHECK (code LIKE 'EXP-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."grammar_rules" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "grammar_rules_code_prefix" CHECK (code LIKE 'GRM-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."learning_patterns" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "learning_patterns_code_prefix" CHECK (code LIKE 'LRN-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."rule_tenses" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "rule_tenses_code_prefix" CHECK (code LIKE 'RTN-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."senses" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "senses_code_prefix" CHECK (code LIKE 'SEN-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."structure_slots" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "structure_slots_code_prefix" CHECK (code LIKE 'SSL-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."structures" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "structures_code_prefix" CHECK (code LIKE 'STR-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."tenses" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "tenses_code_prefix" CHECK (code LIKE 'TEN-_%')
);
--> statement-breakpoint
CREATE TABLE "kb"."word_forms" (
	"code" text PRIMARY KEY NOT NULL,
	CONSTRAINT "word_forms_code_prefix" CHECK (code LIKE 'WFM-_%')
);
