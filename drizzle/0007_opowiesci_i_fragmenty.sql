CREATE TYPE "public"."story_kind" AS ENUM('opowiesc', 'rozdzial');--> statement-breakpoint
CREATE TABLE "media_regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_id" uuid NOT NULL,
	"label" text NOT NULL,
	"rect" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"kind" "story_kind" DEFAULT 'opowiesc' NOT NULL,
	"title" text NOT NULL,
	"date_qualifier" date_qualifier,
	"date_year" smallint,
	"date_month" smallint,
	"date_day" smallint,
	"date2_year" smallint,
	"date2_month" smallint,
	"date2_day" smallint,
	"body" text NOT NULL,
	"source" text,
	"certainty" "certainty" DEFAULT 'do_sprawdzenia' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "stories_date_month_chk" CHECK (date_month IS NULL OR date_month BETWEEN 1 AND 12),
	CONSTRAINT "stories_date_day_chk" CHECK (date_day IS NULL OR (date_day BETWEEN 1 AND 31 AND date_month IS NOT NULL)),
	CONSTRAINT "stories_date2_month_chk" CHECK (date2_month IS NULL OR date2_month BETWEEN 1 AND 12),
	CONSTRAINT "stories_date2_day_chk" CHECK (date2_day IS NULL OR (date2_day BETWEEN 1 AND 31 AND date2_month IS NOT NULL)),
	CONSTRAINT "stories_date_year_chk" CHECK (date_year IS NULL OR date_qualifier IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "story_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_persons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_regions" ADD CONSTRAINT "media_regions_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_media" ADD CONSTRAINT "story_media_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_media" ADD CONSTRAINT "story_media_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_persons" ADD CONSTRAINT "story_persons_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_persons" ADD CONSTRAINT "story_persons_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_regions_media_idx" ON "media_regions" USING btree ("media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "story_media_uq" ON "story_media" USING btree ("story_id","media_id");--> statement-breakpoint
CREATE INDEX "story_media_media_idx" ON "story_media" USING btree ("media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "story_persons_uq" ON "story_persons" USING btree ("story_id","person_id");--> statement-breakpoint
CREATE INDEX "story_persons_person_idx" ON "story_persons" USING btree ("person_id");--> statement-breakpoint

-- Jak ciekawa jest ciekawostka: 1–5, puste = nieoceniona.
ALTER TABLE "curiosities" ADD COLUMN "interest" smallint;--> statement-breakpoint

-- Nowe tabele: RLS włączone, bez polityk (dostęp wyłącznie z serwera aplikacji); role publicznego API bez uprawnień.
ALTER TABLE "media_regions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "stories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "story_persons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "story_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON "media_regions", "stories", "story_persons", "story_media" FROM %I', r);
    END IF;
  END LOOP;
END $$;
