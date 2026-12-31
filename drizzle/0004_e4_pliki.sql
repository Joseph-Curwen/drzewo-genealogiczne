-- E4: zdjęcia i dokumenty — przycięcie zdjęcia profilowego, znacznik trwałego usunięcia plików z kosza (po 30 dniach).
-- Nowych tabel nie ma, więc RLS (włączone w 0001/0003) obejmuje wszystko jak dotąd.

ALTER TABLE "media" ADD COLUMN "purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "persons" ADD COLUMN "profile_crop" jsonb;--> statement-breakpoint
CREATE INDEX "media_event_idx" ON "media" USING btree ("event_id");