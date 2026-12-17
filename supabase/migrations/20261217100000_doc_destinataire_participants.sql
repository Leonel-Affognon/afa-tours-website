-- Facturation : bloc destinataire du paiement et liste des participants (un par ligne).
alter table public.doc_documents
  add column if not exists billing_block text,
  add column if not exists participants text;
