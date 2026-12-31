-- E9: usuwa z bazy CAŁĄ fikcyjną rodzinę (osoby, związki, zdjęcia, miejsca, linki, historię zmian), także to, co
-- dopisano do niej podczas testów. Hasła, administrator z 2FA, sesje i dziennik bezpieczeństwa zostają.
-- Działa tylko raz: gdy w bazie nie ma już oznaczenia „dane przykładowe” albo wysłano już folder badań,
-- przerywa i niczego nie zmienia. Pliki zdjęć przykładowych usunie z magazynu nocne sprzątanie.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "settings" WHERE "key" = 'sample_data' AND "value" NOT IN ('false'::jsonb, 'null'::jsonb)) THEN
    RAISE EXCEPTION 'W bazie nie ma danych przykładowych — przerwano, nic nie zmieniono.';
  END IF;
  IF EXISTS (SELECT 1 FROM "sync_runs") THEN
    RAISE EXCEPTION 'Wysłano już folder badań (prawdziwe dane) — przerwano, nic nie zmieniono.';
  END IF;
END $$;
TRUNCATE "change_log", "sync_runs", "sync_files", "story_media", "story_persons", "stories", "curiosity_persons", "curiosities", "citations", "link_persons", "links", "media_regions", "media_tags", "media", "events", "guardianships", "union_children", "unions", "persons", "places" RESTART IDENTITY CASCADE;
DELETE FROM "settings" WHERE "key" IN ('sample_data', 'me_person_id', 'start_person_id', 'tour_surname', 'family_name');
COMMIT;
