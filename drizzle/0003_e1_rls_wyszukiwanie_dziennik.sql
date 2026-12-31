-- E1: RLS na nowych tabelach, tekst wyszukiwania bez polskich znaków, dziennik bezpieczeństwa tylko do dopisywania.

-- 1. RLS włączone na każdej tabeli, bez polityk (dostęp wyłącznie z serwera aplikacji).
ALTER TABLE "places" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "persons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "unions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "union_children" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "guardianships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "link_persons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "citations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "change_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "security_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 2. Normalizacja do wyszukiwania: małe litery, bez znaków diakrytycznych (NFD), ł→l (NFD nie rozkłada „ł”).
--    Ta sama reguła co normalizeSearch() w src/lib/search/normalize.ts.
CREATE OR REPLACE FUNCTION drzewo_normalize(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT translate(lower(regexp_replace(normalize(coalesce(t, ''), NFD), '[̀-ͯ]', '', 'g')), 'ł', 'l')
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION persons_search_text() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.search_text := btrim(regexp_replace(public.drzewo_normalize(concat_ws(' ',
    array_to_string(NEW.given_names, ' '), NEW.surname, NEW.birth_surname,
    array_to_string(NEW.other_surnames, ' '), NEW.nickname)), '\s+', ' ', 'g'));
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER persons_search_text_trg
BEFORE INSERT OR UPDATE ON "persons"
FOR EACH ROW EXECUTE FUNCTION persons_search_text();--> statement-breakpoint

-- 3. Dziennik bezpieczeństwa: wyłącznie dopisywanie. Usunąć można tylko wpisy starsze niż 12 miesięcy (retencja).
CREATE OR REPLACE FUNCTION security_log_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.at < now() - interval '12 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security_log: wpisy można tylko dopisywać';
END
$$;--> statement-breakpoint

CREATE TRIGGER security_log_append_only_trg
BEFORE UPDATE OR DELETE ON "security_log"
FOR EACH ROW EXECUTE FUNCTION security_log_append_only();--> statement-breakpoint

CREATE OR REPLACE FUNCTION security_log_no_truncate() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'security_log: wpisy można tylko dopisywać';
END
$$;--> statement-breakpoint

CREATE TRIGGER security_log_no_truncate_trg
BEFORE TRUNCATE ON "security_log"
FOR EACH STATEMENT EXECUTE FUNCTION security_log_no_truncate();--> statement-breakpoint

-- 4. Role publicznego API Supabase (anon, authenticated) nie mają dostępu do niczego — także do nowych funkcji.
DO $$
BEGIN
  REVOKE EXECUTE ON FUNCTION drzewo_normalize(text) FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION persons_search_text() FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION security_log_append_only() FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION security_log_no_truncate() FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
  END IF;
END $$;
