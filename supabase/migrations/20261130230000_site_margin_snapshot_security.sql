-- AFA Tours · 30 nov. 2026 : marge de change 7 %, sauvegarde instantanée, durcissement.
-- Déjà appliqué sur la production (migrations apply_migration : site_margin_7_and_snapshot_backup_20261130,
-- backup_schema_lockdown_20261130, proposal_rpc_no_authenticated_execute).

-- 1. Ligne de réglage de la marge de change (7 %), sans écraser une valeur existante
insert into public.afa_site_settings (id, exchange_margin_percent, currency_converter_enabled)
values (true, 7.00, true)
on conflict (id) do nothing;

-- 2. Sauvegarde instantanée (schéma privé, non exposé à l'API)
create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.tours_20261130 as select * from public.tours;
create table if not exists backup.bookings_20261130 as select * from public.bookings;
create table if not exists backup.reviews_20261130 as select * from public.reviews;
create table if not exists backup.messages_20261130 as select * from public.messages;
create table if not exists backup.media_submissions_20261130 as select * from public.media_submissions;
create table if not exists backup.public_media_20261130 as select * from public.public_media;
create table if not exists backup.admin_users_20261130 as select * from public.admin_users;
create table if not exists backup.booking_voice_notes_20261130 as select * from public.booking_voice_notes;
create table if not exists backup.afa_site_settings_20261130 as select * from public.afa_site_settings;
create table if not exists backup.destinations_20261130 as select * from public.destinations;
create table if not exists backup.site_items_20261130 as select * from public.site_items;
create table if not exists backup.visits_20261130 as select * from public.visits;
create table if not exists backup.proposals_20261130 as select * from public.proposals;
create table if not exists backup.notification_log_20261130 as select * from public.notification_log;
create table if not exists backup.doc_settings_20261130 as select * from public.doc_settings;
create table if not exists backup.doc_sequences_20261130 as select * from public.doc_sequences;
create table if not exists backup.doc_clients_20261130 as select * from public.doc_clients;
create table if not exists backup.doc_documents_20261130 as select * from public.doc_documents;
create table if not exists backup.doc_lines_20261130 as select * from public.doc_lines;
create table if not exists backup.doc_payments_20261130 as select * from public.doc_payments;

-- 3. Verrouillage du schéma de sauvegarde
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'backup' loop
    execute format('alter table backup.%I enable row level security', r.tablename);
    execute format('revoke all on table backup.%I from public, anon, authenticated', r.tablename);
  end loop;
end $$;
revoke all on schema backup from public, anon, authenticated;

-- 4. Fonctions de propositions : appel anonyme (page client) seulement, plus pour les comptes connectés
revoke execute on function public.get_proposal(text) from authenticated;
revoke execute on function public.proposal_accept(text) from authenticated;
revoke execute on function public.proposal_suggest(text, text, text) from authenticated;
