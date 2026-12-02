-- E-mail automatique au client quand une visite est confirmée ou annulée.
-- Appelle la fonction notify (même secret que les autres déclencheurs, coffre de la base).
create or replace function public.tg_notify_status()
returns trigger language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
begin
  if new.status is distinct from old.status and new.status in ('confirmed', 'cancelled') then
    perform net.http_post(
      url:='https://lyynaepphjrszkpcytgl.supabase.co/functions/v1/notify',
      headers:=jsonb_build_object('Content-Type','application/json','x-afa-notify',
        (select decrypted_secret from vault.decrypted_secrets where name='afa_notify_secret' limit 1)),
      body:=jsonb_build_object('kind','booking_status','id',new.id::text),
      timeout_milliseconds:=5000);
  end if;
  return new;
exception when others then
  return new;
end $function$;

drop trigger if exists bookings_status_notify on public.bookings;
create trigger bookings_status_notify
  after update of status on public.bookings
  for each row execute function public.tg_notify_status();
