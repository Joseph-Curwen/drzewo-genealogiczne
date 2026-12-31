CREATE TYPE "public"."certainty" AS ENUM('pewne', 'prawdopodobne', 'do_sprawdzenia');--> statement-breakpoint
CREATE TABLE "curiosities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"body" text NOT NULL,
	"source" text,
	"certainty" "certainty" DEFAULT 'do_sprawdzenia' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "curiosity_persons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"curiosity_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_files" (
	"media_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"mime" text NOT NULL,
	"thumb_mime" text,
	"width" integer,
	"height" integer,
	"size_bytes" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"batch_id" uuid,
	"previous_id" bigint,
	"summary" jsonb NOT NULL,
	"base" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "curiosity_persons" ADD CONSTRAINT "curiosity_persons_curiosity_id_curiosities_id_fk" FOREIGN KEY ("curiosity_id") REFERENCES "public"."curiosities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curiosity_persons" ADD CONSTRAINT "curiosity_persons_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "curiosity_persons_uq" ON "curiosity_persons" USING btree ("curiosity_id","person_id");--> statement-breakpoint
CREATE INDEX "curiosity_persons_person_idx" ON "curiosity_persons" USING btree ("person_id");--> statement-breakpoint

-- Nowe tabele: RLS włączone, bez polityk (dostęp wyłącznie z serwera aplikacji); role publicznego API bez uprawnień.
ALTER TABLE "curiosities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "curiosity_persons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON "curiosities", "curiosity_persons", "sync_files", "sync_runs" FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE "sync_runs_id_seq" FROM %I', r);
    END IF;
  END LOOP;
END $$;
