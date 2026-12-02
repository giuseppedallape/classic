-- Migrazione scritta a mano (drizzle-kit generate --custom).
-- Anche l'albero delle voci di import non deve avere cicli (funzione in 0001).
CREATE TRIGGER import_items_no_cycle
  BEFORE INSERT OR UPDATE OF parent_item_id ON system.import_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hierarchy_cycle('parent_item_id');
