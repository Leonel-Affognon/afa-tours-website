-- Visites « via le site » : une réservation confirmée crée automatiquement une visite (origine = site).
-- Une seule visite par réservation. Les demandes non confirmées n'apparaissent pas dans les visites.

create unique index if not exists visits_site_booking_unique
  on public.visits (booking_id)
  where origin = 'site' and booking_id is not null;

create or replace function public.visit_from_confirmed_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vid uuid;
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') then
    insert into public.visits (visit_date, tour, client, pax, origin, booking_id, source, notes)
    values (
      coalesce(new.preferred_date, current_date),
      coalesce(new.tour_name, ''),
      coalesce(new.full_name, ''),
      greatest(1, coalesce(new.party_size, 1)),
      'site',
      new.id,
      'Site web',
      'Réservation ' || new.reference
    )
    on conflict (booking_id) where origin = 'site' and booking_id is not null do nothing
    returning id into vid;

    if vid is not null then
      insert into public.visit_nationalities (visit_id, nationality, persons)
      values (
        vid,
        coalesce(nullif(trim(new.nationality), ''), 'Non précisée'),
        greatest(1, coalesce(new.party_size, 1))
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_visit_on_confirm on public.bookings;
create trigger bookings_visit_on_confirm
  after insert or update of status on public.bookings
  for each row execute function public.visit_from_confirmed_booking();

-- Rattrapage des réservations déjà confirmées (sans doublon grâce à l'index unique).
do $$
declare
  b record;
  vid uuid;
begin
  for b in select * from public.bookings where status = 'confirmed' loop
    insert into public.visits (visit_date, tour, client, pax, origin, booking_id, source, notes)
    values (
      coalesce(b.preferred_date, current_date),
      coalesce(b.tour_name, ''),
      coalesce(b.full_name, ''),
      greatest(1, coalesce(b.party_size, 1)),
      'site',
      b.id,
      'Site web',
      'Réservation ' || b.reference
    )
    on conflict (booking_id) where origin = 'site' and booking_id is not null do nothing
    returning id into vid;

    if vid is not null then
      insert into public.visit_nationalities (visit_id, nationality, persons)
      values (vid, coalesce(nullif(trim(b.nationality), ''), 'Non précisée'), greatest(1, coalesce(b.party_size, 1)));
    end if;
  end loop;
end;
$$;
