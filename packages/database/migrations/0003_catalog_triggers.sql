-- Migrazione scritta a mano (drizzle-kit generate --custom): ciò che Drizzle non sa esprimere.

-- Nessun ciclo nelle gerarchie (D-10). La funzione è in 0001_extensions_and_functions.sql.
CREATE TRIGGER work_parts_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON catalog.work_parts
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hierarchy_cycle('parent_id');
--> statement-breakpoint
CREATE TRIGGER genres_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON catalog.genres
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hierarchy_cycle('parent_id');
--> statement-breakpoint
CREATE TRIGGER instruments_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON catalog.instruments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hierarchy_cycle('parent_id');
--> statement-breakpoint

-- Posizione univoca tra fratelli, radici comprese (NULLS NOT DISTINCT). DEFERRABLE perché il
-- riordino dei fratelli in transazione scambia posizioni: il service usa
-- SET CONSTRAINTS catalog.work_parts_sibling_position_key DEFERRED.
ALTER TABLE catalog.work_parts
  ADD CONSTRAINT work_parts_sibling_position_key
  UNIQUE NULLS NOT DISTINCT (work_id, parent_id, position)
  DEFERRABLE INITIALLY IMMEDIATE;
