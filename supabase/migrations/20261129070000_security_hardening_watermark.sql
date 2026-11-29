-- Audit de sécurité du 29 nov. 2026 + filigrane automatique des photos.

-- 1. Journal des notifications : réservé aux administrateurs avec double vérification (avant : tout compte connecté).
drop policy if exists notif_admin_read on public.notification_log;
create policy notif_admin_read on public.notification_log for select to authenticated
  using (private.is_admin() and ((select auth.jwt()) ->> 'aal') = 'aal2');

-- 2. Plus aucun dépôt anonyme dans le stockage privé ni de note vocale anonyme
--    (le site public ne les utilise plus ; les envois passent par la fonction public-intake).
drop policy if exists "Public may upload incoming media only" on storage.objects;
drop policy if exists "Public can attach voice note to booking" on public.booking_voice_notes;

-- 3. Limite d'usage : ajout de l'assistant de discussion (« chat »), jusqu'à 60 par heure.
create or replace function public.consume_intake_rate_limit(p_ip_hash text, p_action text, p_limit integer)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare v_count integer;
begin
  if p_ip_hash is null or length(p_ip_hash) <> 64
     or p_action not in ('booking','message','review','media','chat')
     or p_limit < 1 or p_limit > 60 then
    raise exception 'Invalid rate limit arguments';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_ip_hash || ':' || p_action, 0));
  select count(*)::integer into v_count from public.intake_rate_limits
   where ip_hash = p_ip_hash and action = p_action and created_at >= pg_catalog.now() - interval '1 hour';
  if v_count >= p_limit then return false; end if;
  insert into public.intake_rate_limits (ip_hash, action) values (p_ip_hash, p_action);
  return true;
end;
$function$;
revoke execute on function public.consume_intake_rate_limit(text,text,integer) from public, anon, authenticated;

-- 4. Suivi du filigrane (une photo n'est jamais filigranée deux fois).
create table if not exists public.media_watermarks (
  path text primary key,
  done_at timestamptz not null default now()
);
alter table public.media_watermarks enable row level security;
create policy "Content roles manage watermarks" on public.media_watermarks for all to authenticated
  using (private.can_edit_content() and ((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (private.can_edit_content() and ((select auth.jwt()) ->> 'aal') = 'aal2');
revoke all on public.media_watermarks from anon;

-- 5. Fonction notify : appels signés par un secret gardé dans le coffre (vault) de la base.
--    (le secret « afa_notify_secret » est créé à part dans vault ; la fonction le vérifie via notify_secret_ok.)
create or replace function public.notify_secret_ok(p_secret text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists(select 1 from vault.decrypted_secrets where name='afa_notify_secret' and decrypted_secret = p_secret);
$function$;
revoke execute on function public.notify_secret_ok(text) from public, anon, authenticated;
grant execute on function public.notify_secret_ok(text) to service_role;
create or replace function public.tg_notify_event()
 returns trigger language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
begin
  perform net.http_post(
    url:='https://lyynaepphjrszkpcytgl.supabase.co/functions/v1/notify',
    headers:=jsonb_build_object('Content-Type','application/json','x-afa-notify',
      (select decrypted_secret from vault.decrypted_secrets where name='afa_notify_secret' limit 1)),
    body:=jsonb_build_object('kind','event','table',TG_TABLE_NAME,'id',new.id::text),
    timeout_milliseconds:=5000);
  return new;
exception when others then
  return new;
end $function$;

create or replace function private.notify_daily()
 returns void language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
begin
  perform net.http_post(
    url:='https://lyynaepphjrszkpcytgl.supabase.co/functions/v1/notify',
    headers:=jsonb_build_object('Content-Type','application/json','x-afa-notify',
      (select decrypted_secret from vault.decrypted_secrets where name='afa_notify_secret' limit 1)),
    body:='{"kind":"daily"}'::jsonb, timeout_milliseconds:=20000);
end $function$;
revoke execute on function private.notify_daily() from public, anon, authenticated;
select cron.alter_job((select jobid from cron.job where jobname='afa-daily-reminders'), command := 'select private.notify_daily()');
