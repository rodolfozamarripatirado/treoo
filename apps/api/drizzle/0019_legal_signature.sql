CREATE TABLE "treoo"."legal_age" (
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"band" text NOT NULL,
	"set_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_age_academy_id_user_id_pk" PRIMARY KEY("academy_id","user_id"),
	CONSTRAINT "legal_age_band" CHECK ("treoo"."legal_age"."band" in ('under13', '13to17', 'adult'))
);
--> statement-breakpoint
CREATE TABLE "treoo"."legal_guardian_link" (
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_guardian_link_academy_id_user_id_pk" PRIMARY KEY("academy_id","user_id"),
	CONSTRAINT "legal_guardian_link_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "treoo"."legal_school" (
	"academy_id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"address" text NOT NULL,
	"privacy_email" text NOT NULL,
	"retention_years" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_school_retention" CHECK ("treoo"."legal_school"."retention_years" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "treoo"."legal_signature" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"document" text NOT NULL,
	"version" text NOT NULL,
	"text_hash" text NOT NULL,
	"decision" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer" text NOT NULL,
	"relation" text,
	"draft" boolean NOT NULL,
	"signed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "legal_signature_decision" CHECK ("treoo"."legal_signature"."decision" in ('signed', 'yes', 'no')),
	CONSTRAINT "legal_signature_signer" CHECK ("treoo"."legal_signature"."signer" in ('self', 'guardian')),
	CONSTRAINT "legal_signature_name_not_blank" CHECK (length(btrim("treoo"."legal_signature"."signer_name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "treoo"."legal_text" (
	"hash" text PRIMARY KEY NOT NULL,
	"document" text NOT NULL,
	"version" text NOT NULL,
	"lang" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "treoo"."legal_age" ADD CONSTRAINT "legal_age_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_age" ADD CONSTRAINT "legal_age_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_age" ADD CONSTRAINT "legal_age_set_by_app_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "treoo"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_guardian_link" ADD CONSTRAINT "legal_guardian_link_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_guardian_link" ADD CONSTRAINT "legal_guardian_link_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_guardian_link" ADD CONSTRAINT "legal_guardian_link_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "treoo"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_school" ADD CONSTRAINT "legal_school_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_signature" ADD CONSTRAINT "legal_signature_academy_id_academy_id_fk" FOREIGN KEY ("academy_id") REFERENCES "treoo"."academy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_signature" ADD CONSTRAINT "legal_signature_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "treoo"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treoo"."legal_signature" ADD CONSTRAINT "legal_signature_text_hash_legal_text_hash_fk" FOREIGN KEY ("text_hash") REFERENCES "treoo"."legal_text"("hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "legal_signature_latest_idx" ON "treoo"."legal_signature" USING btree ("academy_id","user_id","document","signed_at");