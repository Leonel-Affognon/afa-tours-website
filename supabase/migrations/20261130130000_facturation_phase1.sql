-- AFA Tours · Facturation, phase 1 : devis (DEV), factures proforma (FP), factures (FAC), reçus (REC) et paiements.
-- ATTENTION : fichier préparé mais NON appliqué. À appliquer seulement après validation de Coach Léonel.

-- ---------------------------------------------------------------
-- 1. Réglages des documents (une seule ligne)
-- ---------------------------------------------------------------
create table if not exists public.doc_settings (
  id boolean primary key default true check (id),
  legal_name text not null default 'AFA Tours',
  address text not null default 'Porto-Novo, Bénin',
  phones text not null default '+229 01 97 16 56 46 · +229 01 61 95 68 04',
  email text not null default 'afatours23@gmail.com',
  rate_usd numeric(12,2) check (rate_usd is null or rate_usd > 0),  -- FCFA pour 1 USD
  rate_eur numeric(12,2) check (rate_eur is null or rate_eur > 0),  -- FCFA pour 1 EUR
  rates_updated_at timestamptz,
  validity_days integer not null default 15 check (validity_days between 1 and 365),
  signers_by_type jsonb not null default
    '{"DEV":["leonel"],"FP":["leonel","ferdinand"],"FAC":["leonel","ferdinand"],"REC":["leonel"]}'::jsonb,
  payment_modes jsonb not null default
    '["Espèces","Mobile Money (MTN, Moov, Celtiis)","Carte bancaire","Paiement en ligne (site)","Virement bancaire","Chèque","Western Union / MoneyGram / Ria","PayPal","Autre"]'::jsonb,
  conditions text not null default 'Une facture émise ne se modifie pas : toute correction se fait par avoir.',
  updated_at timestamptz not null default now()
);
insert into public.doc_settings (id) values (true) on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- 2. Numérotation continue (jamais remise à zéro), format fixe : AFT-TYPE-AAAA-NNNNNN
-- ---------------------------------------------------------------
create table if not exists public.doc_sequences (
  type text primary key check (type in ('DEV','FP','FAC','REC')),
  last_number bigint not null default 0
);
insert into public.doc_sequences (type) values ('DEV'),('FP'),('FAC'),('REC') on conflict (type) do nothing;

create or replace function public.doc_next_number(p_type text)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare v bigint;
begin
  update public.doc_sequences set last_number = last_number + 1
   where type = p_type
   returning last_number into v;
  if v is null then raise exception 'Type de document inconnu'; end if;
  return 'AFT-' || p_type || '-' || to_char(now() at time zone 'Africa/Porto-Novo', 'YYYY') || '-' || lpad(v::text, 6, '0');
end;
$$;

-- ---------------------------------------------------------------
-- 3. Clients (réutilisables)
-- ---------------------------------------------------------------
create table if not exists public.doc_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  country text,
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists doc_clients_name_key on public.doc_clients (lower(name));

-- ---------------------------------------------------------------
-- 4. Documents et lignes
-- ---------------------------------------------------------------
create table if not exists public.doc_documents (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('DEV','FP','FAC','REC')),
  number text unique,
  status text not null default 'brouillon' check (status in ('brouillon','emis','accepte','annule')),
  client_id uuid references public.doc_clients(id) on delete set null,
  client_name text not null,
  client_phone text,
  client_email text,
  client_country text,
  lang text not null default 'fr' check (lang in ('fr','en')),
  currencies text[] not null default array['FCFA']::text[],
  signers text[] not null default '{}'::text[],
  valid_until date,
  notes text,
  rate_usd numeric(12,2),
  rate_eur numeric(12,2),
  margin_percent numeric(6,2),
  total_fcfa bigint,
  total_usd bigint,
  total_eur bigint,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.doc_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.doc_documents(id) on delete cascade,
  position integer not null default 0,
  label text not null,
  details text,
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_price_fcfa bigint not null default 0 check (unit_price_fcfa >= 0)
);
create index if not exists doc_lines_document_idx on public.doc_lines (document_id, position);

-- ---------------------------------------------------------------
-- 5. Paiements (acomptes et soldes), dans la devise reçue
-- ---------------------------------------------------------------
create table if not exists public.doc_payments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.doc_documents(id) on delete restrict,
  paid_on date not null default current_date,
  method text not null,
  currency text not null check (currency in ('FCFA','USD','EUR')),
  amount numeric(14,2) not null check (amount > 0),
  rate numeric(12,2),               -- FCFA pour 1 unité de devise (1 pour FCFA)
  amount_fcfa bigint not null default 0 check (amount_fcfa >= 0),  -- calculé par trigger
  reference text,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists doc_payments_document_idx on public.doc_payments (document_id);

-- Calcul automatique de l'équivalent FCFA à chaque paiement
create or replace function public.doc_payment_fcfa()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.currency = 'FCFA' then
    new.rate := 1;
    new.amount_fcfa := round(new.amount);
  else
    if new.rate is null or new.rate <= 0 then
      raise exception 'Taux de change requis pour %', new.currency;
    end if;
    new.amount_fcfa := round(new.amount * new.rate);
  end if;
  return new;
end;
$$;
drop trigger if exists doc_payment_fcfa_trg on public.doc_payments;
create trigger doc_payment_fcfa_trg before insert or update on public.doc_payments
  for each row execute function public.doc_payment_fcfa();

-- ---------------------------------------------------------------
-- 6. Verrouillage : un document émis ne se modifie plus
-- ---------------------------------------------------------------
create or replace function public.doc_lock_documents()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'brouillon' then raise exception 'Document émis : suppression interdite (faites un avoir)'; end if;
    return old;
  end if;
  if old.status <> 'brouillon' and (
       new.type is distinct from old.type or new.number is distinct from old.number
    or new.client_name is distinct from old.client_name or new.client_phone is distinct from old.client_phone
    or new.client_email is distinct from old.client_email or new.client_country is distinct from old.client_country
    or new.lang is distinct from old.lang or new.currencies is distinct from old.currencies
    or new.signers is distinct from old.signers or new.valid_until is distinct from old.valid_until
    or new.notes is distinct from old.notes or new.rate_usd is distinct from old.rate_usd
    or new.rate_eur is distinct from old.rate_eur or new.margin_percent is distinct from old.margin_percent
    or new.total_fcfa is distinct from old.total_fcfa or new.total_usd is distinct from old.total_usd
    or new.total_eur is distinct from old.total_eur or new.issued_at is distinct from old.issued_at
  ) then
    raise exception 'Document émis : seul le statut peut changer';
  end if;
  return new;
end;
$$;
drop trigger if exists doc_lock_documents_trg on public.doc_documents;
create trigger doc_lock_documents_trg before update or delete on public.doc_documents
  for each row execute function public.doc_lock_documents();

create or replace function public.doc_lock_lines()
returns trigger
language plpgsql
set search_path = public
as $$
declare st text;
begin
  select status into st from public.doc_documents
   where id = coalesce(new.document_id, old.document_id);
  -- st est nul si le document parent vient d'être supprimé (suppression en cascade) : autorisé
  if st is not null and st <> 'brouillon' then
    raise exception 'Document émis : lignes verrouillées';
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists doc_lock_lines_trg on public.doc_lines;
create trigger doc_lock_lines_trg before insert or update or delete on public.doc_lines
  for each row execute function public.doc_lock_lines();

-- ---------------------------------------------------------------
-- 7. Émission : numéro, totaux FCFA / USD / EUR figés
--    Marge = réglage existant du site (afa_site_settings.exchange_margin_percent)
--    FCFA arrondi au 500 supérieur ; USD et EUR à l'unité supérieure.
-- ---------------------------------------------------------------
create or replace function public.doc_issue(p_id uuid)
returns public.doc_documents
language plpgsql
security invoker
set search_path = public
as $$
declare
  d public.doc_documents;
  s public.doc_settings;
  margin numeric;
  sub bigint;
  n text;
begin
  select * into d from public.doc_documents where id = p_id for update;
  if not found then raise exception 'Document introuvable'; end if;
  if d.status <> 'brouillon' then raise exception 'Ce document est déjà émis'; end if;
  if not exists (select 1 from public.doc_lines where document_id = p_id) then
    raise exception 'Ajoutez au moins une ligne avant d''émettre';
  end if;

  select * into s from public.doc_settings where id = true;
  select exchange_margin_percent into margin from public.afa_site_settings where id = true;
  margin := coalesce(margin, 7);  -- 7 % par défaut si la ligne de réglages n'existe pas

  select coalesce(sum(round(quantity * unit_price_fcfa)), 0)::bigint into sub
    from public.doc_lines where document_id = p_id;

  n := public.doc_next_number(d.type);

  update public.doc_documents set
    number = n,
    status = 'emis',
    issued_at = now(),
    rate_usd = case when 'USD' = any (currencies) then s.rate_usd end,
    rate_eur = case when 'EUR' = any (currencies) then s.rate_eur end,
    margin_percent = margin,
    total_fcfa = ceil(sub / 500.0)::bigint * 500,
    total_usd = case when 'USD' = any (currencies) and s.rate_usd is not null
                     then ceil(sub / s.rate_usd * (1 + margin / 100))::bigint end,
    total_eur = case when 'EUR' = any (currencies) and s.rate_eur is not null
                     then ceil(sub / s.rate_eur * (1 + margin / 100))::bigint end
   where id = p_id
  returning * into d;

  return d;
end;
$$;

-- Solde à payer, calculé (FCFA)
create or replace view public.doc_balances with (security_invoker = true) as
select d.id,
       d.total_fcfa,
       coalesce(sum(p.amount_fcfa), 0)::bigint as paid_fcfa,
       (coalesce(d.total_fcfa, 0) - coalesce(sum(p.amount_fcfa), 0))::bigint as balance_fcfa
  from public.doc_documents d
  left join public.doc_payments p on p.document_id = d.id
 group by d.id, d.total_fcfa;

-- ---------------------------------------------------------------
-- 8. Sécurité : administrateurs seulement (double vérification, comme les autres tables admin)
--    Réglages modifiables par le propriétaire seulement.
-- ---------------------------------------------------------------
alter table public.doc_settings enable row level security;
alter table public.doc_sequences enable row level security;
alter table public.doc_clients enable row level security;
alter table public.doc_documents enable row level security;
alter table public.doc_lines enable row level security;
alter table public.doc_payments enable row level security;

create policy doc_settings_admin_read on public.doc_settings for select to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_settings_owner_write on public.doc_settings for update to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2'
         and exists (select 1 from public.admin_users where user_id = (select auth.uid()) and role = 'owner'))
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');

create policy doc_sequences_admin on public.doc_sequences for all to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_clients_admin on public.doc_clients for all to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_documents_admin on public.doc_documents for all to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_lines_admin on public.doc_lines for all to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_payments_admin_read on public.doc_payments for select to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_payments_admin_insert on public.doc_payments for insert to authenticated
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_payments_owner_change on public.doc_payments for update to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2'
         and exists (select 1 from public.admin_users where user_id = (select auth.uid()) and role = 'owner'))
  with check (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');
create policy doc_payments_owner_delete on public.doc_payments for delete to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2'
         and exists (select 1 from public.admin_users where user_id = (select auth.uid()) and role = 'owner'));
