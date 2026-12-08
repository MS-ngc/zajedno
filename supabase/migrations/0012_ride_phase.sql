-- Slice 5b: the passenger follows the ride (SPEC-slice-5.md). The phase of a confirmed
-- ride (confirmed, on the way, near, at the stop, riding, arrived) is worked out from the
-- driver's events and the planned minutes between stops. No location.

-- Rides run by the test panel for a made-up driver: their estimates ignore the planned
-- time, so a ride on another date can be tried now.
alter table public.ride_runs add column sim boolean not null default false;

-- Numbers for the ride, in one place.
create function public.ride_settings()
returns table (near_min int)
language sql immutable
as $$
  select 3  -- "Vozač stiže" when the estimated arrival is 3 minutes away or less
$$;

-- Phase of my request's ride and the estimated time that goes with it:
--   confirmed | on_way (eta: boarding) | near (eta: boarding) | at_stop
--   | riding (eta: alighting) | arrived | no_show; null for requests that are not rides.
-- Estimate = the later of the planned time at the stop and the last event (Kreni, or
-- arriving at or leaving a stop) plus the planned minutes from there.
create function public.ride_phase(req_id uuid, out phase text, out eta timestamptz)
language plpgsql stable
set search_path = public
as $$
declare
  q public.ride_requests;
  x public.ride_runs;
  dep int;
  ob int;      -- planned minutes to the boarding stop
  oa int;      -- planned minutes to the alighting stop
  obase int;   -- planned minutes to the stop of the last event
  base timestamptz;
begin
  select * into q from public.ride_requests where id = req_id;
  if q.status = 'completed' then
    phase := case when q.rode then 'arrived' else 'no_show' end;
    return;
  end if;
  if q.status is distinct from 'accepted' then return; end if;

  select * into x from public.ride_runs y where y.route_id = q.route_id and y.ride_date = q.ride_date;
  if x.route_id is null then phase := 'confirmed'; return; end if;
  if x.finished_at is not null then phase := 'arrived'; return; end if;

  select r.dep_min into dep from public.routes r where r.id = q.route_id;
  select s.offset_min into ob from public.route_stops s where s.route_id = q.route_id and s.seq = q.board_seq;
  select s.offset_min into oa from public.route_stops s where s.route_id = q.route_id and s.seq = q.alight_seq;
  if x.at_seq is null then
    base := x.started_at;
    select s.offset_min into obase from public.route_stops s where s.route_id = q.route_id order by s.seq limit 1;
  else
    base := x.at_time;
    select s.offset_min into obase from public.route_stops s where s.route_id = q.route_id and s.seq = x.at_seq;
  end if;

  if x.at_seq is null or x.at_seq < q.board_seq then
    eta := base + make_interval(mins => ob - obase);
    if not x.sim then eta := greatest(eta, public.ride_start(q.ride_date, dep + ob)); end if;
    phase := case when eta <= now() + make_interval(mins => (select near_min from public.ride_settings()))
                  then 'near' else 'on_way' end;
  elsif x.at_seq = q.board_seq and not x.departed then
    phase := 'at_stop';
  elsif x.at_seq >= q.alight_seq then
    phase := 'arrived';
  else
    eta := base + make_interval(mins => oa - obase);
    if not x.sim then eta := greatest(eta, public.ride_start(q.ride_date, dep + oa)); end if;
    if eta <= now() then
      phase := 'arrived';
      eta := null;
    else
      phase := 'riding';
    end if;
  end if;
end
$$;

revoke all on function public.ride_settings() from public, anon, authenticated;
revoke all on function public.ride_phase(uuid) from public, anon, authenticated;

-- My requests now also carry the ride's phase, its estimate and whether I rode.
drop function public.my_requests();
create function public.my_requests()
returns table (
  id           uuid,
  route_id     text,
  ride_date    date,
  status       text,
  seen         boolean,
  expires_at   timestamptz,
  board_stop   text,
  alight_stop  text,
  board_min    int,
  owner_name   text,
  rating       numeric,
  rides        int,
  car          text,
  plate        text,
  price_cents  int,
  simulated    boolean,     -- the driver is made up: the test panel may answer
  phase        text,
  eta          timestamptz,
  rode         boolean
)
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  perform public.expire_requests();
  perform public.close_old_runs();
  return query
  select q.id, q.route_id, q.ride_date, q.status, q.seen, q.expires_at,
         bs.name, als.name, q.board_min, p.display_name, p.rating, p.rides, r.car,
         case when q.status in ('accepted', 'completed') then r.plate end,
         r.price_cents, p.auth_user_id is null,
         ph.phase, ph.eta, q.rode
  from public.ride_requests q
  join public.routes r on r.id = q.route_id
  join public.profiles p on p.id = r.owner_id
  join public.route_stops bs on bs.route_id = q.route_id and bs.seq = q.board_seq
  join public.route_stops als on als.route_id = q.route_id and als.seq = q.alight_seq
  cross join lateral public.ride_phase(q.id) ph
  where q.passenger_id = public.my_profile_id()
    and q.status <> 'cancelled'
    and (not q.seen or (q.status in ('pending', 'accepted') and q.ride_date >= public.today_zg()))
  order by q.ride_date, q.board_min;
end
$$;
revoke all on function public.my_requests() from public, anon;
grant execute on function public.my_requests() to authenticated;

-- Cancel my waiting request or my confirmed ride, until the driver is at my stop
-- (replaces "until the boarding time" from slice 4). The seat is freed.
create or replace function public.cancel_request(request_id uuid)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  q public.ride_requests;
begin
  perform public.expire_requests();
  select * into q from public.ride_requests x where x.id = cancel_request.request_id for update;
  if not found or q.passenger_id is distinct from public.my_profile_id() then
    raise exception 'Zahtjev nije tvoj.';
  end if;
  if q.status not in ('pending', 'accepted') then
    raise exception 'Taj zahtjev se više ne može otkazati.';
  end if;
  if exists (select 1 from public.ride_runs x
             where x.route_id = q.route_id and x.ride_date = q.ride_date and x.at_seq >= q.board_seq) then
    raise exception 'Vozač je već na tvojoj točki.';
  end if;
  update public.ride_requests set status = 'cancelled', decided_at = now(), seen = true where id = q.id;
end
$$;

-- Test panel "Simuliraj vožnju": a made-up driver drives my confirmed ride, on any date.
-- step: 'start' (Kreni), 'next' (the next thing I would see), 'finish' (Završi vožnju).
create function public.sim_ride_step(request_id uuid, step text)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  q public.ride_requests;
  x public.ride_runs;
  ob int;
  oa int;
  ofirst int;
  ph text;
begin
  select * into q from public.ride_requests y where y.id = sim_ride_step.request_id;
  if not found or q.passenger_id is distinct from public.my_profile_id() then
    raise exception 'Zahtjev nije tvoj.';
  end if;
  if exists (select 1 from public.routes r join public.profiles p on p.id = r.owner_id
             where r.id = q.route_id and p.auth_user_id is not null) then
    raise exception 'Testna ploča radi samo s izmišljenim vozačima.';
  end if;
  perform public.close_old_runs();
  select * into x from public.ride_runs y where y.route_id = q.route_id and y.ride_date = q.ride_date for update;
  if x.finished_at is not null then raise exception 'Vožnja je završena.'; end if;
  if q.status <> 'accepted' then raise exception 'Vožnja nije potvrđena.'; end if;

  select s.offset_min into ob from public.route_stops s where s.route_id = q.route_id and s.seq = q.board_seq;
  select s.offset_min into oa from public.route_stops s where s.route_id = q.route_id and s.seq = q.alight_seq;
  select s.offset_min into ofirst from public.route_stops s where s.route_id = q.route_id order by s.seq limit 1;

  if step = 'start' then
    if x.route_id is not null then raise exception 'Vožnja je već krenula.'; end if;
    -- the driver reaches my stop in 6 minutes
    insert into public.ride_runs (route_id, ride_date, started_at, sim)
    values (q.route_id, q.ride_date, now() + make_interval(mins => 6 - (ob - ofirst)), true);
    return;
  end if;
  if x.route_id is null then raise exception 'Vožnja još nije krenula.'; end if;

  if step = 'finish' then
    perform public.complete_run(q.route_id, q.ride_date, '{}');
    return;
  end if;
  if step <> 'next' then raise exception 'Nepoznat korak.'; end if;

  ph := (public.ride_phase(q.id)).phase;
  if ph = 'on_way' then
    -- time passes: the driver is 2 minutes away
    update public.ride_runs y set started_at = now() + make_interval(mins => 2 - (ob - ofirst)), at_seq = null, at_time = null, departed = false
    where y.route_id = q.route_id and y.ride_date = q.ride_date;
  elsif ph = 'near' then
    update public.ride_runs y set at_seq = q.board_seq, at_time = now(), departed = false
    where y.route_id = q.route_id and y.ride_date = q.ride_date;
  elsif ph = 'at_stop' then
    update public.ride_runs y set departed = true, at_time = now()
    where y.route_id = q.route_id and y.ride_date = q.ride_date;
  elsif ph = 'riding' then
    -- time passes: the planned minutes to my stop are over
    update public.ride_runs y set at_time = now() - make_interval(mins => oa - ob + 1)
    where y.route_id = q.route_id and y.ride_date = q.ride_date;
  else
    perform public.complete_run(q.route_id, q.ride_date, '{}');
  end if;
end
$$;
revoke all on function public.sim_ride_step(uuid, text) from public, anon;
grant execute on function public.sim_ride_step(uuid, text) to authenticated;
