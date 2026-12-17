-- Facturation : nombre de personnes, indépendant de la liste des noms.
alter table public.doc_documents add column if not exists nb_personnes integer;
