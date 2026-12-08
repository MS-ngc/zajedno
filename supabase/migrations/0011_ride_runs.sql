-- Slice 5a: today's ride, driver side (SPEC-slice-5.md). The driver starts the ride,
-- reports arriving at and leaving the stops where passengers board, and finishes it,
-- marking passengers who did not come. No location: events only.

create table public.ride_runs (
  route_id    text not null references public.routes (id) on delete cascade,
  ride_date   date not null,
  started_at  timestamptz not null default now(),
  at_seq      int,                  -- last stop reported; null until the first one
  at_time     timestamptz,          -- when the driver arrived at at_seq, or left it
  departed    boolean not null default false, -- left at_seq (Krećem dalje)
  finished_at timestamptz,
  primary key (route_id, ride_date)
);
alter table public.ride_runs enable row level security;
revoke all on public.ride_runs from anon, authenticated;

-- A finished ride: completed, and whether the passenger came.
alter table public.ride_requests drop constraint ride_requests_status_check;
alter table public.ride_requests add constraint ride_requests_status_check
  check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'driver_cancelled', 'completed'));
alter table public.ride_requests add column rode boolean;

-- Finish a ride: accepted passengers become completed, all as having ridden except
-- no_show; the ride counts for the driver and for each passenger who rode.
create function public.complete_run(route_id text, ride_date date, no_show uuid[])
returns void
language plpgsql
set search_path = public
as $$
begin
  update public.profiles p set rides = p.rides + 1
  where p.id = (select r.owner_id from public.routes r where r.id = complete_run.route_id)
     or p.id in (select q.passenger_id from public.ride_requests q
                 where q.route_id = complete_run.route_id and q.ride_date = complete_run.ride_date
                   and q.status = 'accepted' and not (q.id = any (no_show)));
  update public.ride_requests q
  set status = 'completed', rode = not (q.id = any (no_show)), decided_at = now(), seen = false
  where q.route_id = complete_run.route_id and q.ride_date = complete_run.ride_date and q.status = 'accepted';
  update public.ride_runs x set finished_at = now()
  where x.route_id = complete_run.route_id and x.ride_date = complete_run.ride_date;
end
$$;

-- Rides started on an earlier day and never finished end by themselves, everyone as
-- having ridden. Called by the functions that read rides, like expire_requests.
create function public.close_old_runs()
returns void
language plpgsql
set search_path = public
as $$
declare
  x record;
begin
  for x in select r.route_id, r.ride_date from public.ride_runs r
           where r.finished_at is null and r.ride_date < public.today_zg() for update loop
    perform public.complete_run(x.route_id, x.ride_date, '{}');
  end loop;
end
$$;

-- A ride of this route is under way (started, not finished), on that date or any date.
create function public.run_in_progress(route_id text, ride_date date default null)
returns boolean
language sql stable
set search_path = public
as $$
  select exists (select 1 from public.ride_runs x
                 where x.route_id = run_in_progress.route_id and x.finished_at is null
                   and (run_in_progress.ride_date is null or x.ride_date = run_in_progress.ride_date))
$$;

-- The route, if it is mine; otherwise an error.
create function public.my_route(route_id text)
returns public.routes
language plpgsql stable
set search_path = public
as $$
declare
  r public.routes;
begin
  select * into r from public.routes x where x.id = my_route.route_id and x.owner_id = public.my_profile_id();
  if r.id is null then raise exception 'Ruta nije tvoja.'; end if;
  return r;
end
$$;

revoke all on function public.complete_run(text, date, uuid[]) from public, anon, authenticated;
revoke all on function public.close_old_runs() from public, anon, authenticated;
revoke all on function public.run_in_progress(text, date) from public, anon, authenticated;
revoke all on function public.my_route(text) from public, anon, authenticated;

-- My rides today that have confirmed passengers and are not finished.
create function public.today_rides()
returns table (
  route_id   text,
  ride_date  date,
  dep_min    int,
  first_stop text,
  last_stop  text,
  passengers int,
  started    boolean
)
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  perform public.close_old_runs();
  return query
  select r.id, public.today_zg(), r.dep_min,
         (select s.name from public.route_stops s where s.route_id = r.id order by s.seq limit 1),
         (select s.name from public.route_stops s where s.route_id = r.id order by s.seq desc limit 1),
         (select count(*)::int from public.ride_requests q
          where q.route_id = r.id and q.ride_date = public.today_zg() and q.status = 'accepted'),
         x.route_id is not null
  from public.routes r
  left join public.ride_runs x on x.route_id = r.id and x.ride_date = public.today_zg()
  where r.owner_id = public.my_profile_id()
    and x.finished_at is null
    and (x.route_id is not null
         or exists (select 1 from public.ride_requests q
                    where q.route_id = r.id and q.ride_date = public.today_zg() and q.status = 'accepted'))
  order by r.dep_min;
end
$$;

-- Everything the driver's ride screen needs, as one document: the route, the run so far,
-- the stops with how many board there, and the passengers in boarding order.
create function public.ride_view(route_id text, ride_date date)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  r public.routes := public.my_route(ride_view.route_id);
begin
  perform public.close_old_runs();
  return jsonb_build_object(
    'route_id', r.id,
    'ride_date', ride_view.ride_date,
    'dep_min', r.dep_min,
    'price_cents', r.price_cents,
    'run', (select to_jsonb(x) - 'route_id' - 'ride_date' from public.ride_runs x
            where x.route_id = r.id and x.ride_date = ride_view.ride_date),
    'stops', (select jsonb_agg(jsonb_build_object(
                'seq', s.seq, 'name', s.name, 'offset_min', s.offset_min,
                'lat', st_y(s.geog::geometry), 'lng', st_x(s.geog::geometry),
                'boarding', (select count(*) from public.ride_requests q
                             where q.route_id = r.id and q.ride_date = ride_view.ride_date
                               and q.status = 'accepted' and q.board_seq = s.seq)) order by s.seq)
              from public.route_stops s where s.route_id = r.id),
    'passengers', coalesce((select jsonb_agg(jsonb_build_object(
                'id', q.id, 'name', p.display_name, 'rating', p.rating,
                'board_seq', q.board_seq, 'board_stop', bs.name, 'board_min', r.dep_min + bs.offset_min,
                'alight_stop', als.name, 'status', q.status, 'rode', q.rode)
                order by q.board_seq, p.display_name)
              from public.ride_requests q
              join public.profiles p on p.id = q.passenger_id
              join public.route_stops bs on bs.route_id = q.route_id and bs.seq = q.board_seq
              join public.route_stops als on als.route_id = q.route_id and als.seq = q.alight_seq
              where q.route_id = r.id and q.ride_date = ride_view.ride_date
                and q.status in ('accepted', 'completed', 'cancelled')), '[]')
  );
end
$$;

create function public.start_ride(route_id text, ride_date date)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  r public.routes := public.my_route(start_ride.route_id);
begin
  perform public.close_old_runs();
  if start_ride.ride_date <> public.today_zg() then
    raise exception 'Vožnju možeš pokrenuti samo na dan vožnje.';
  end if;
  if not r.active or not ((extract(isodow from start_ride.ride_date)::int - 1) = any (r.days)) then
    raise exception 'Ruta danas ne vozi.';
  end if;
  if exists (select 1 from public.route_cancellations c where c.route_id = r.id and c.ride_date = start_ride.ride_date) then
    raise exception 'Taj dan je otkazan.';
  end if;
  if exists (select 1 from public.ride_runs x where x.route_id = r.id and x.ride_date = start_ride.ride_date) then
    raise exception 'Vožnja je već krenula.';
  end if;
  if not exists (select 1 from public.ride_requests q
                 where q.route_id = r.id and q.ride_date = start_ride.ride_date and q.status = 'accepted') then
    raise exception 'Nema potvrđenih putnika.';
  end if;
  insert into public.ride_runs (route_id, ride_date) values (r.id, start_ride.ride_date);
end
$$;

-- The ride, if it is mine and under way; otherwise an error.
create function public.my_run(route_id text, ride_date date)
returns public.ride_runs
language plpgsql
set search_path = public
as $$
declare
  x public.ride_runs;
begin
  perform public.my_route(my_run.route_id);
  select * into x from public.ride_runs y
  where y.route_id = my_run.route_id and y.ride_date = my_run.ride_date and y.finished_at is null
  for update;
  if x.route_id is null then raise exception 'Vožnja nije u tijeku.'; end if;
  return x;
end
$$;
revoke all on function public.my_run(text, date) from public, anon, authenticated;

-- "Na točki": the driver is at a later stop where a confirmed passenger boards.
create function public.arrive_at_stop(route_id text, ride_date date, seq int)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  x public.ride_runs := public.my_run(arrive_at_stop.route_id, arrive_at_stop.ride_date);
begin
  if x.at_seq is not null and not x.departed then
    raise exception 'Prvo javi da krećeš dalje.';
  end if;
  if arrive_at_stop.seq <= coalesce(x.at_seq, -1) then
    raise exception 'Ta točka je već prošla.';
  end if;
  if not exists (select 1 from public.ride_requests q
                 where q.route_id = x.route_id and q.ride_date = x.ride_date
                   and q.status = 'accepted' and q.board_seq = arrive_at_stop.seq) then
    raise exception 'Na toj točki nitko ne ulazi.';
  end if;
  update public.ride_runs y set at_seq = arrive_at_stop.seq, at_time = now(), departed = false
  where y.route_id = x.route_id and y.ride_date = x.ride_date;
end
$$;

-- "Krećem dalje": the passengers at this stop are in; the driver drives on.
create function public.depart_stop(route_id text, ride_date date)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  x public.ride_runs := public.my_run(depart_stop.route_id, depart_stop.ride_date);
begin
  if x.at_seq is null or x.departed then
    raise exception 'Nisi na točki.';
  end if;
  update public.ride_runs y set departed = true, at_time = now()
  where y.route_id = x.route_id and y.ride_date = x.ride_date;
end
$$;

-- "Završi vožnju": everyone rode except the passengers in no_show.
create function public.finish_ride(route_id text, ride_date date, no_show uuid[])
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  x public.ride_runs := public.my_run(finish_ride.route_id, finish_ride.ride_date);
begin
  if exists (select 1 from unnest(coalesce(no_show, '{}')) n(id)
             where not exists (select 1 from public.ride_requests q
                               where q.id = n.id and q.route_id = x.route_id and q.ride_date = x.ride_date
                                 and q.status = 'accepted')) then
    raise exception 'Putnik nije u ovoj vožnji.';
  end if;
  perform public.complete_run(x.route_id, x.ride_date, coalesce(no_show, '{}'));
end
$$;

-- No cancelling a day or switching a route off while its ride is under way.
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
  if not set_route_active.active then
    perform public.close_old_runs();
    if public.run_in_progress(set_route_active.route_id) then
      raise exception 'Vožnja je u tijeku. Završi je prije otkazivanja.';
    end if;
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
  if public.run_in_progress(r.id, cancel_ride_day.ride_date) then
    raise exception 'Vožnja je u tijeku. Završi je prije otkazivanja.';
  end if;
  insert into public.route_cancellations (route_id, ride_date)
  values (r.id, cancel_ride_day.ride_date)
  on conflict do nothing;
  perform public.cancel_passengers(r.id, cancel_ride_day.ride_date, cancel_ride_day.ride_date);
end
$$;

revoke all on function public.today_rides() from public, anon;
revoke all on function public.ride_view(text, date) from public, anon;
revoke all on function public.start_ride(text, date) from public, anon;
revoke all on function public.arrive_at_stop(text, date, int) from public, anon;
revoke all on function public.depart_stop(text, date) from public, anon;
revoke all on function public.finish_ride(text, date, uuid[]) from public, anon;
grant execute on function public.today_rides() to authenticated;
grant execute on function public.ride_view(text, date) to authenticated;
grant execute on function public.start_ride(text, date) to authenticated;
grant execute on function public.arrive_at_stop(text, date, int) to authenticated;
grant execute on function public.depart_stop(text, date) to authenticated;
grant execute on function public.finish_ride(text, date, uuid[]) to authenticated;

-- Test panel: a made-up passenger with a confirmed seat on today's ride of one of my
-- active routes, even if its time has passed, so a ride can be tried at any hour.
-- Boards at the first stop that has no confirmed passenger yet, else at the first stop.
create function public.sim_today_passenger()
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  me uuid := public.my_profile_id();
  c record;
  new_id uuid;
begin
  perform public.expire_requests();
  select r.id as route_id, r.dep_min, p.id as passenger_id,
         (select max(s.seq) from public.route_stops s where s.route_id = r.id) as last_seq,
         coalesce((select min(s.seq) from public.route_stops s
                   where s.route_id = r.id
                     and s.seq < (select max(t.seq) from public.route_stops t where t.route_id = r.id)
                     and not exists (select 1 from public.ride_requests q
                                     where q.route_id = r.id and q.ride_date = public.today_zg()
                                       and q.status = 'accepted' and q.board_seq = s.seq)), 0) as board_seq
  into c
  from public.routes r
  cross join public.profiles p
  where r.owner_id = me and r.active
    and (extract(isodow from public.today_zg())::int - 1) = any (r.days)
    and not exists (select 1 from public.route_cancellations x where x.route_id = r.id and x.ride_date = public.today_zg())
    and not exists (select 1 from public.ride_runs x where x.route_id = r.id and x.ride_date = public.today_zg())
    and public.free_seats(r.id, public.today_zg()) > 0
    and p.id in ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000103')
    and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.status = 'pending')
    and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.route_id = r.id and q.ride_date = public.today_zg())
  order by r.dep_min, p.id
  limit 1;

  if c.route_id is null then
    raise exception 'Nema današnje vožnje za koju bi testni putnik mogao dobiti mjesto.';
  end if;
  insert into public.ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, status, expires_at, decided_at)
  values (c.route_id, public.today_zg(), c.passenger_id, c.board_seq, c.last_seq,
          c.dep_min + (select s.offset_min from public.route_stops s where s.route_id = c.route_id and s.seq = c.board_seq),
          'accepted', now(), now())
  returning id into new_id;
  return new_id;
end
$$;
revoke all on function public.sim_today_passenger() from public, anon;
grant execute on function public.sim_today_passenger() to authenticated;
