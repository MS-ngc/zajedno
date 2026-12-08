-- Slice 4b: requests on the driver's own routes (SPEC-slice-4.md). The driver accepts or
-- declines; the test panel "Simuliraj putnika" sends requests from made-up passengers.
-- Cancelling a day or switching a route off cancels its passengers.

-- Made-up passengers for the test panel (cannot sign in). Here rather than in seed.sql,
-- so that applying only this migration to the hosted database adds them too.
insert into public.profiles (id, display_name, rating, rides) values
('00000000-0000-4000-8000-000000000101', 'Ivana M.', 4.8, 33),
('00000000-0000-4000-8000-000000000102', 'Petar K.', 4.9, 21),
('00000000-0000-4000-8000-000000000103', 'Lana B.', 4.7, 12)
on conflict (id) do nothing;

-- Requests for my routes: waiting ones, and answers for rides from today on.
create function public.route_requests()
returns table (
  id             uuid,
  route_id       text,
  ride_date      date,
  status         text,
  passenger_name text,
  rating         numeric,
  rides          int,
  board_stop     text,
  alight_stop    text,
  board_min      int,
  created_at     timestamptz,
  expires_at     timestamptz,
  simulated      boolean   -- the passenger is made up
)
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  perform public.expire_requests();
  return query
  select q.id, q.route_id, q.ride_date, q.status, p.display_name, p.rating, p.rides,
         bs.name, als.name, q.board_min, q.created_at, q.expires_at, p.auth_user_id is null
  from public.ride_requests q
  join public.routes r on r.id = q.route_id
  join public.profiles p on p.id = q.passenger_id
  join public.route_stops bs on bs.route_id = q.route_id and bs.seq = q.board_seq
  join public.route_stops als on als.route_id = q.route_id and als.seq = q.alight_seq
  where r.owner_id = public.my_profile_id()
    and q.status <> 'driver_cancelled'
    and q.ride_date >= public.today_zg()
  order by q.status <> 'pending', q.ride_date, q.board_min, q.created_at;
end
$$;

create function public.decide_request(request_id uuid, accept boolean)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if not exists (select 1 from public.ride_requests q join public.routes r on r.id = q.route_id
                 where q.id = decide_request.request_id and r.owner_id = public.my_profile_id()) then
    raise exception 'Zahtjev nije za tvoju rutu.';
  end if;
  perform public.settle_request(decide_request.request_id, case when accept then 'accept' else 'decline' end);
end
$$;

-- Test panel: a made-up passenger asks for the next ride of one of my active routes,
-- from its first stop to its last. Each made-up passenger waits for one answer at a time.
create function public.sim_passenger_request()
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  me uuid := public.my_profile_id();
  c record;
  new_id uuid;
begin
  if not exists (select 1 from public.routes r where r.owner_id = me and r.active) then
    raise exception 'Prvo objavi rutu.';
  end if;
  perform public.expire_requests();

  select r.id as route_id, d::date as ride_date, r.dep_min, p.id as passenger_id,
         (select max(s.seq) from public.route_stops s where s.route_id = r.id) as last_seq
  into c
  from public.routes r
  cross join generate_series(public.today_zg(), public.today_zg() + (select days_ahead from public.request_settings()), interval '1 day') d
  cross join public.profiles p
  where r.owner_id = me and r.active
    and (extract(isodow from d)::int - 1) = any (r.days)
    and not exists (select 1 from public.route_cancellations x where x.route_id = r.id and x.ride_date = d::date)
    and public.ride_start(d::date, r.dep_min) > now()
    and public.free_seats(r.id, d::date) > 0
    and p.id in ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000103')
    and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.status = 'pending')
    and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.route_id = r.id and q.ride_date = d::date)
  order by public.ride_start(d::date, r.dep_min), p.id
  limit 1;

  if c.route_id is null then
    if not exists (select 1 from public.profiles p
                   where p.id in ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000103')
                     and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.status = 'pending')) then
      raise exception 'Svi testni putnici već čekaju odgovor.';
    end if;
    raise exception 'Nema vožnje za koju bi testni putnik mogao poslati zahtjev.';
  end if;

  insert into public.ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, expires_at)
  values (c.route_id, c.ride_date, c.passenger_id, 0, c.last_seq, c.dep_min,
          public.request_deadline(now(), c.ride_date, c.dep_min))
  returning id into new_id;
  return new_id;
end
$$;

-- Test panel: the oldest waiting request from a made-up passenger on my routes expires.
create function public.sim_expire()
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  req uuid;
begin
  perform public.expire_requests();
  select q.id into req
  from public.ride_requests q
  join public.routes r on r.id = q.route_id
  join public.profiles p on p.id = q.passenger_id
  where r.owner_id = public.my_profile_id() and q.status = 'pending' and p.auth_user_id is null
  order by q.created_at
  limit 1;
  if req is null then
    raise exception 'Nema zahtjeva na čekanju.';
  end if;
  perform public.settle_request(req, 'expire');
end
$$;

-- Passengers of a cancelled ride are told: their requests become driver_cancelled.
create function public.cancel_passengers(route_id text, from_date date, to_date date)
returns void
language sql
set search_path = public
as $$
  update public.ride_requests q
  set status = 'driver_cancelled', decided_at = now(), seen = false
  where q.route_id = cancel_passengers.route_id
    and q.ride_date between from_date and to_date
    and q.status in ('pending', 'accepted')
$$;

create or replace function public.set_route_active(route_id text, active boolean)
returns void
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  me uuid := public.my_profile_id();
begin
  if not exists (select 1 from public.routes r where r.id = set_route_active.route_id and r.owner_id = me) then
    raise exception 'Ruta nije tvoja.';
  end if;
  if set_route_active.active and (select count(*) from public.routes r where r.owner_id = me and r.active
                                  and r.id <> set_route_active.route_id) >= 10 then
    raise exception 'Možeš imati najviše 10 aktivnih ruta. Isključi neku od postojećih.';
  end if;
  update public.routes r set active = set_route_active.active where r.id = set_route_active.route_id;
  if not set_route_active.active then
    perform public.cancel_passengers(set_route_active.route_id, public.today_zg(), 'infinity'::date);
  end if;
end
$$;

create or replace function public.cancel_ride_day(route_id text, ride_date date)
returns void
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  r public.routes;
begin
  select * into r from public.routes x where x.id = cancel_ride_day.route_id and x.owner_id = public.my_profile_id();
  if r.id is null then raise exception 'Ruta nije tvoja.'; end if;
  if cancel_ride_day.ride_date not between current_date and current_date + 13 then
    raise exception 'Možeš otkazati samo dan u sljedeća dva tjedna.';
  end if;
  if not ((extract(isodow from cancel_ride_day.ride_date)::int - 1) = any (r.days)) then
    raise exception 'Ruta taj dan ionako ne vozi.';
  end if;
  insert into public.route_cancellations (route_id, ride_date)
  values (r.id, cancel_ride_day.ride_date)
  on conflict do nothing;
  perform public.cancel_passengers(r.id, cancel_ride_day.ride_date, cancel_ride_day.ride_date);
end
$$;

revoke all on function public.cancel_passengers(text, date, date) from public, anon, authenticated;
revoke all on function public.route_requests() from public, anon;
revoke all on function public.decide_request(uuid, boolean) from public, anon;
revoke all on function public.sim_passenger_request() from public, anon;
revoke all on function public.sim_expire() from public, anon;
grant execute on function public.route_requests() to authenticated;
grant execute on function public.decide_request(uuid, boolean) to authenticated;
grant execute on function public.sim_passenger_request() to authenticated;
grant execute on function public.sim_expire() to authenticated;
