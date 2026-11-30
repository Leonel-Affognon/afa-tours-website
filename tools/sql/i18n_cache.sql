-- AFA Tours : cache des traductions (appliqué le 30 nov. 2026)
create table if not exists public.i18n_cache (
  h text not null,
  lang text not null,
  src text not null,
  out text not null,
  provider text,
  created_at timestamptz not null default now(),
  primary key (h, lang)
);
alter table public.i18n_cache enable row level security;
revoke all on public.i18n_cache from anon, authenticated;
create index if not exists i18n_cache_created_idx on public.i18n_cache (created_at);
