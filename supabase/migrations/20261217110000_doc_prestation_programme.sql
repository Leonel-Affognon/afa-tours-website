-- Facturation : prestation, date de prestation et programme (blocs de la facture).
alter table public.doc_documents
  add column if not exists prestation text,
  add column if not exists date_prestation text,
  add column if not exists programme text;
