-- Migrazione scritta a mano (drizzle-kit generate --custom): estensioni e funzioni di supporto.

-- Ricerca per somiglianza e senza accenti (D-16). Entrambe "trusted": basta essere owner del db.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
--> statement-breakpoint

-- unaccent() non è IMMUTABLE e quindi non si può usare negli indici: questo wrapper con dizionario
-- esplicito sì. Usare sempre public.f_unaccent(lower(x)) sia negli indici sia nelle query.
CREATE OR REPLACE FUNCTION public.f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;
--> statement-breakpoint

-- Trigger generico contro i cicli nelle gerarchie ad adjacency list (D-10).
-- Argomenti: nome della colonna padre. La tabella deve avere una colonna "id".
-- Solleva check_violation con CONSTRAINT = <tabella>_no_cycle.
CREATE OR REPLACE FUNCTION public.prevent_hierarchy_cycle() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  parent_col text := TG_ARGV[0];
  new_parent uuid;
  found boolean;
BEGIN
  EXECUTE format('SELECT ($1).%I', parent_col) INTO new_parent USING NEW;
  IF new_parent IS NULL THEN
    RETURN NEW;
  END IF;
  IF new_parent = NEW.id THEN
    found := true;
  ELSE
    EXECUTE format(
      'WITH RECURSIVE ancestors(id) AS (
         SELECT %1$I FROM %2$I.%3$I WHERE id = $1
         UNION
         SELECT t.%1$I FROM %2$I.%3$I t JOIN ancestors a ON t.id = a.id WHERE t.%1$I IS NOT NULL
       )
       SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = $2)',
      parent_col, TG_TABLE_SCHEMA, TG_TABLE_NAME)
    INTO found USING new_parent, NEW.id;
  END IF;
  IF found THEN
    RAISE EXCEPTION 'ciclo nella gerarchia di %.%: % non può avere come antenato se stesso',
        TG_TABLE_SCHEMA, TG_TABLE_NAME, NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_no_cycle';
  END IF;
  RETURN NEW;
END
$$;
