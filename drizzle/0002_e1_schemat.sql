CREATE TYPE "public"."change_action" AS ENUM('create', 'update', 'delete');--> statement-breakpoint
CREATE TYPE "public"."child_relation" AS ENUM('biologiczne', 'adoptowane', 'przysposobione', 'wychowanek');--> statement-breakpoint
CREATE TYPE "public"."date_qualifier" AS ENUM('dokladna', 'ok', 'przed', 'po', 'miedzy');--> statement-breakpoint
CREATE TYPE "public"."link_kind" AS ENUM('wikipedia', 'artykul', 'nekrolog', 'baza', 'grob', 'inne');--> statement-breakpoint
CREATE TYPE "public"."media_kind" AS ENUM('portret', 'nagrobek', 'dokument', 'rodzinne', 'inne');--> statement-breakpoint
CREATE TYPE "public"."place_kind" AS ENUM('miejscowosc', 'parafia', 'cmentarz', 'inne');--> statement-breakpoint
CREATE TYPE "public"."sex" AS ENUM('M', 'K', 'N');--> statement-breakpoint
CREATE TYPE "public"."union_end" AS ENUM('smierc', 'rozwod', 'separacja', 'brak');--> statement-breakpoint
CREATE TYPE "public"."union_type" AS ENUM('malzenstwo', 'nieformalny', 'nieznany');--> statement-breakpoint
CREATE TABLE "change_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"editor_name" text,
	"role" "role",
	"action" "change_action" NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"batch_id" uuid NOT NULL,
	"batch_label" text,
	"undo_of" uuid,
	"undone_by" uuid,
	"session_id" text
);
--> statement-breakpoint
CREATE TABLE "citations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"person_id" uuid,
	"union_id" uuid,
	"media_id" uuid,
	"link_id" uuid,
	"page" integer,
	"reference" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citations_subject_chk" CHECK (num_nonnulls("citations"."event_id", "citations"."person_id", "citations"."union_id") = 1),
	CONSTRAINT "citations_source_chk" CHECK (num_nonnulls("citations"."media_id", "citations"."link_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid,
	"union_id" uuid,
	"type" text NOT NULL,
	"custom_label" text,
	"date_qualifier" date_qualifier,
	"date_year" smallint,
	"date_month" smallint,
	"date_day" smallint,
	"date2_year" smallint,
	"date2_month" smallint,
	"date2_day" smallint,
	"date_sort_key" bigint GENERATED ALWAYS AS (CASE WHEN date_year IS NULL THEN NULL
  WHEN date_qualifier = 'przed' THEN ((date_year::bigint * 10000) + COALESCE(date_month, 0) * 100 + COALESCE(date_day, 0)) * 10 - 1
  WHEN date_qualifier = 'po' THEN ((date_year::bigint * 10000) + COALESCE(date_month, 99) * 100 + COALESCE(date_day, 99)) * 10 + 9
  ELSE ((date_year::bigint * 10000) + COALESCE(date_month, 0) * 100 + COALESCE(date_day, 0)) * 10 + 5 END) STORED,
	"place_id" uuid,
	"description" text,
	"cemetery_section" text,
	"grave_row" text,
	"grave_number" text,
	"grave_lat" double precision,
	"grave_lng" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "events_owner_chk" CHECK (num_nonnulls("events"."person_id", "events"."union_id") = 1),
	CONSTRAINT "events_date_month_chk" CHECK (date_month IS NULL OR date_month BETWEEN 1 AND 12),
	CONSTRAINT "events_date_day_chk" CHECK (date_day IS NULL OR (date_day BETWEEN 1 AND 31 AND date_month IS NOT NULL)),
	CONSTRAINT "events_date2_month_chk" CHECK (date2_month IS NULL OR date2_month BETWEEN 1 AND 12),
	CONSTRAINT "events_date2_day_chk" CHECK (date2_day IS NULL OR (date2_day BETWEEN 1 AND 31 AND date2_month IS NOT NULL)),
	CONSTRAINT "events_date_year_chk" CHECK (date_year IS NULL OR date_qualifier IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "guardianships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"child_id" uuid NOT NULL,
	"guardian_id" uuid NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_persons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"kind" "link_kind" DEFAULT 'inne' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "links_url_chk" CHECK ("links"."url" ~* '^https?://')
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "media_kind" NOT NULL,
	"mime_type" text NOT NULL,
	"storage_path" text NOT NULL,
	"thumb_path" text,
	"original_path" text,
	"width" integer,
	"height" integer,
	"page_count" integer,
	"caption" text,
	"date_qualifier" date_qualifier,
	"date_year" smallint,
	"date_month" smallint,
	"date_day" smallint,
	"date2_year" smallint,
	"date2_month" smallint,
	"date2_day" smallint,
	"place_id" uuid,
	"event_id" uuid,
	"size_bytes" integer,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_date_month_chk" CHECK (date_month IS NULL OR date_month BETWEEN 1 AND 12),
	CONSTRAINT "media_date_day_chk" CHECK (date_day IS NULL OR (date_day BETWEEN 1 AND 31 AND date_month IS NOT NULL)),
	CONSTRAINT "media_date2_month_chk" CHECK (date2_month IS NULL OR date2_month BETWEEN 1 AND 12),
	CONSTRAINT "media_date2_day_chk" CHECK (date2_day IS NULL OR (date2_day BETWEEN 1 AND 31 AND date2_month IS NOT NULL)),
	CONSTRAINT "media_date_year_chk" CHECK (date_year IS NULL OR date_qualifier IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "media_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"face" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "persons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"given_names" text[] DEFAULT '{}'::text[] NOT NULL,
	"surname" text,
	"birth_surname" text,
	"other_surnames" text[] DEFAULT '{}'::text[] NOT NULL,
	"nickname" text,
	"sex" "sex" DEFAULT 'N' NOT NULL,
	"living_override" boolean,
	"occupation" text,
	"bio" text,
	"profile_media_id" uuid,
	"gedcom_xref" text,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" "place_kind" DEFAULT 'miejscowosc' NOT NULL,
	"details" text,
	"lat" double precision,
	"lng" double precision,
	"geocoded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "security_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"role" "role",
	"ip" text,
	"user_agent" text,
	"country" text,
	"details" jsonb
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "union_children" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"union_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"relation" "child_relation" DEFAULT 'biologiczne' NOT NULL,
	"birth_order" smallint,
	"is_primary" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "unions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_a_id" uuid,
	"partner_b_id" uuid,
	"type" "union_type" DEFAULT 'malzenstwo' NOT NULL,
	"order_a" smallint DEFAULT 1 NOT NULL,
	"order_b" smallint DEFAULT 1 NOT NULL,
	"end_reason" "union_end",
	"notes" text,
	"gedcom_xref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "unions_partners_chk" CHECK ("unions"."partner_a_id" IS DISTINCT FROM "unions"."partner_b_id" OR "unions"."partner_a_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "credentials" ADD COLUMN "totp_last_step" bigint;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_union_id_unions_id_fk" FOREIGN KEY ("union_id") REFERENCES "public"."unions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_union_id_unions_id_fk" FOREIGN KEY ("union_id") REFERENCES "public"."unions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardianships" ADD CONSTRAINT "guardianships_child_id_persons_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardianships" ADD CONSTRAINT "guardianships_guardian_id_persons_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_persons" ADD CONSTRAINT "link_persons_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_persons" ADD CONSTRAINT "link_persons_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tags" ADD CONSTRAINT "media_tags_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tags" ADD CONSTRAINT "media_tags_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "union_children" ADD CONSTRAINT "union_children_union_id_unions_id_fk" FOREIGN KEY ("union_id") REFERENCES "public"."unions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "union_children" ADD CONSTRAINT "union_children_child_id_persons_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unions" ADD CONSTRAINT "unions_partner_a_id_persons_id_fk" FOREIGN KEY ("partner_a_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unions" ADD CONSTRAINT "unions_partner_b_id_persons_id_fk" FOREIGN KEY ("partner_b_id") REFERENCES "public"."persons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_log_created_idx" ON "change_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "change_log_entity_idx" ON "change_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "change_log_batch_idx" ON "change_log" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "citations_event_idx" ON "citations" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "citations_person_idx" ON "citations" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "events_person_idx" ON "events" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "events_union_idx" ON "events" USING btree ("union_id");--> statement-breakpoint
CREATE UNIQUE INDEX "guardianships_uq" ON "guardianships" USING btree ("child_id","guardian_id");--> statement-breakpoint
CREATE UNIQUE INDEX "link_persons_uq" ON "link_persons" USING btree ("link_id","person_id");--> statement-breakpoint
CREATE INDEX "link_persons_person_idx" ON "link_persons" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "media_tags_uq" ON "media_tags" USING btree ("media_id","person_id");--> statement-breakpoint
CREATE INDEX "media_tags_person_idx" ON "media_tags" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "persons_surname_idx" ON "persons" USING btree ("surname","birth_surname");--> statement-breakpoint
CREATE INDEX "security_log_at_idx" ON "security_log" USING btree ("at");--> statement-breakpoint
CREATE UNIQUE INDEX "union_children_union_child_uq" ON "union_children" USING btree ("union_id","child_id");--> statement-breakpoint
CREATE INDEX "union_children_child_idx" ON "union_children" USING btree ("child_id");--> statement-breakpoint
CREATE INDEX "unions_partner_a_idx" ON "unions" USING btree ("partner_a_id");--> statement-breakpoint
CREATE INDEX "unions_partner_b_idx" ON "unions" USING btree ("partner_b_id");