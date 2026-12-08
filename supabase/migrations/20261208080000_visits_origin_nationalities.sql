-- Visites : origine (site / terrain), lien vers une réservation et un document,
-- et répartition des nationalités par groupe (une ligne par nationalité, « Non précisée » inclus).
-- Table public.visits : 0 ligne en production au moment de la rédaction ; migration sans reprise de données.

alter table public.visits
  add column if not exists origin text not null default 'terrain'
    check (origin in ('site', 'terrain')),
  add column if not exists booking_id uuid references public.bookings(id) on delete set null,
  add column if not exists document_id uuid references public.doc_documents(id) on delete set null,
  add column if not exists adults integer check (adults is null or adults >= 0),
  add column if not exists children integer check (children is null or children >= 0);

create index if not exists visits_booking_id_idx on public.visits (booking_id);
create index if not exists visits_document_id_idx on public.visits (document_id);

create table if not exists public.visit_nationalities (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits(id) on delete cascade,
  nationality text not null check (length(trim(nationality)) > 0),
  persons integer not null check (persons >= 1),
  created_at timestamptz not null default now()
);

create index if not exists visit_nationalities_visit_id_idx on public.visit_nationalities (visit_id);

alter table public.visit_nationalities enable row level security;

drop policy if exists "visit_nationalities_admin_all" on public.visit_nationalities;
create policy "visit_nationalities_admin_all" on public.visit_nationalities
  for all
  to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
