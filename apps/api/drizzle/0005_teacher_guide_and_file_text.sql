ALTER TYPE "treoo"."extraction_status" ADD VALUE 'file' BEFORE 'failed';--> statement-breakpoint
ALTER TABLE "treoo"."lesson" ADD COLUMN "teacher_guide" jsonb;