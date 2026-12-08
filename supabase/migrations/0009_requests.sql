-- Slice 4a: ride requests, passenger side (SPEC-slice-4.md). A passenger asks for one
-- seat on a ride (route and date); the driver accepts, declines or lets it expire.
-- Accepted requests take seats. The test panel answers for made-up drivers.

create table public.ride_requests (
  id           uuid primary key default gen_random_uuid(),
  route_id     text not null references public.routes (id) on delete cascade,
  ride_date    date not null,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  board_seq    int  not null,
  alight_seq   int  not null,
  board_min    int  not null,              -- planned boarding time, minutes after midnight
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'driver_cancelled')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,       -- a pending request expires at this moment
  decided_at   timestamptz,
  seen         boolean not null default true, -- false: an answer the passenger has not seen yet
  check (alight_seq > board_seq),
  unique (route_id, ride_date, passenger_id)
);
-- One pending request per passenger. Stale pending rows are expired before every insert.
create unique index ride_requests_one_pending on public.ride_requests (passenger_id) where status = 'pending';
create index ride_requests_ride on public.ride_requests (route_id, ride_date) where status = 'accepted';

alter table public.ride_requests enable row level security;
revoke all on public.ride_requests from anon, authenticated;

-- Numbers for requests, in one place.
create function public.request_settings()
returns table (answer_min int, days_ahead int)
language sql immutable
as $$
  select 15,  -- the driver answers within 15 minutes
         13   -- requests for today and the next 13 days, as on the search screen
$$;

-- The moment a ride passes a stop: date and minutes after midnight, Zagreb time.
create function public.ride_start(ride_date date, minute int)
returns timestamptz
language sql immutable
as $$
  select (ride_date + make_interval(mins => minute)) at time zone 'Europe/Zagreb'
$$;

create function public.today_zg()
returns date
language sql stable
as $$
  select (now() at time zone 'Europe/Zagreb')::date
$$;

-- A pending request waits 15 minutes, or until the boarding time if that is sooner.
create function public.request_deadline(created timestamptz, ride_date date, board_min int)
returns timestamptz
language sql immutable
set search_path = public
as $$
  select least(created + make_interval(mins => (select answer_min from public.request_settings())),
               public.ride_start(ride_date, board_min))
$$;

-- Status as it stands now: a pending request past its deadline counts as expired,
-- also in read-only functions that cannot store it.
create function public.live_status(status text, expires_at timestamptz)
returns text
language sql stable
as $$
  select case when status = 'pending' and expires_at <= now() then 'expired' else status end
$$;

-- Stores expiry for pending requests past their deadline. Called by every function that writes.
create function public.expire_requests()
returns void
language sql
set search_path = public
as $$
  update public.ride_requests
  set status = 'expired', decided_at = expires_at, seen = false
  where status = 'pending' and expires_at <= now()
$$;

-- Free seats on one date: the car's seats minus accepted requests.
create or replace function public.free_seats(route_id text, ride_date date)
returns int
language sql stable
set search_path = public
as $$
  select r.seats - (select count(*)::int from public.ride_requests q
                    where q.route_id = r.id and q.ride_date = free_seats.ride_date and q.status = 'accepted')
  from public.routes r where r.id = free_seats.route_id
$$;

-- Accept, decline or expire one pending request. Callers check who may do it.
create function public.settle_request(req_id uuid, outcome text)
returns void
language plpgsql
set search_path = public
as $$
declare
  q public.ride_requests;
begin
  perform public.expire_requests();
  select * into q from public.ride_requests where id = req_id for update;
  if q.status <> 'pending' then
    raise exception 'Zahtjev više ne čeka odgovor.';
  end if;
  if outcome = 'accept' then
    perform 1 from public.routes where id = q.route_id for update; -- one decision at a time per route
    if public.free_seats(q.route_id, q.ride_date) < 1 then
      raise exception 'Nema više slobodnih mjesta za taj dan.';
    end if;
    update public.ride_requests set status = 'accepted', decided_at = now(), seen = false where id = req_id;
  elsif outcome = 'decline' then
    update public.ride_requests set status = 'declined', decided_at = now(), seen = false where id = req_id;
  elsif outcome = 'expire' then
    update public.ride_requests
    set status = 'expired', created_at = least(created_at, now() - make_interval(mins => (select answer_min from public.request_settings()))),
        expires_at = now(), decided_at = now(), seen = false
    where id = req_id;
  else
    raise exception 'Nepoznat ishod.';
  end if;
end
$$;

revoke all on function public.request_settings() from public, anon, authenticated;
revoke all on function public.ride_start(date, int) from public, anon, authenticated;
revoke all on function public.today_zg() from public, anon, authenticated;
revoke all on function public.request_deadline(timestamptz, date, int) from public, anon, authenticated;
revoke all on function public.live_status(text, timestamptz) from public, anon, authenticated;
revoke all on function public.expire_requests() from public, anon, authenticated;
revoke all on function public.free_seats(text, date) from public, anon, authenticated;
revoke all on function public.settle_request(uuid, text) from public, anon, authenticated;

-- Search: the passenger's own requests replace the declined list sent by the app.
drop function public.match_routes(double precision, double precision, double precision, double precision, date, int, boolean, text[]);
drop function public.explain_routes(double precision, double precision, double precision, double precision, date, int, boolean, text[]);

create function public.explain_routes(
  from_lat double precision,
  from_lng double precision,
  to_lat   double precision,
  to_lng   double precision,
  ride_date date,
  time_min int,
  relaxed  boolean default false
)
returns table (
  route_id       text,
  owner_name     text,
  rating         numeric,
  rides          int,
  car            text,
  price_cents    int,
  seats          int,
  board_stop     text,
  alight_stop    text,
  walk_board_m   int,
  walk_alight_m  int,
  board_min      int,
  diff_min       int,
  board_seq      int,
  alight_seq     int,
  request_status text,   -- my pending or accepted request for this ride, else null
  shown          boolean,
  reasons        text[]
)
language sql stable security definer
set search_path = public, extensions
as $$
  with s as (select * from public.match_settings(relaxed)),
  dd as (select extract(isodow from explain_routes.ride_date)::int - 1 as dow),
  me as (select id from public.profiles where auth_user_id = auth.uid()),
  o as (select st_setsrid(st_makepoint(from_lng, from_lat), 4326)::geography as geog),
  d as (select st_setsrid(st_makepoint(to_lng, to_lat), 4326)::geography as geog),
  -- my requests for rides on this date, with expiry applied
  mr as (
    select q.route_id, public.live_status(q.status, q.expires_at) as st
    from public.ride_requests q
    where q.passenger_id = (select id from me) and q.ride_date = explain_routes.ride_date
  ),
  -- boarding: the stop nearest the start (first one on a tie)
  b as (
    select distinct on (rs.route_id) rs.route_id, rs.seq, rs.name, rs.offset_min,
           public.walk_m(o.geog, rs.geog) as w
    from public.route_stops rs cross join o
    order by rs.route_id, public.walk_m(o.geog, rs.geog), rs.seq
  ),
  -- alighting: the stop nearest the destination, after the boarding stop
  a as (
    select distinct on (rs.route_id) rs.route_id, rs.seq, rs.name,
           public.walk_m(d.geog, rs.geog) as w
    from public.route_stops rs
    join b on b.route_id = rs.route_id and rs.seq > b.seq
    cross join d
    order by rs.route_id, public.walk_m(d.geog, rs.geog), rs.seq
  ),
  x as (
    select r.id, p.display_name, p.rating, p.rides, r.car, r.price_cents,
           public.free_seats(r.id, explain_routes.ride_date) as seats,
           b.name as board_name, a.name as alight_name, b.seq as bseq, a.seq as aseq, b.w as bw, a.w as aw,
           r.dep_min + b.offset_min as bt,
           r.dep_min + b.offset_min - time_min as diff,
           case when mr.st in ('pending', 'accepted') then mr.st end as req,
           array_remove(array[
             case when r.owner_id = (select id from me) then 'Tvoja vlastita ruta' end,
             case when not r.active then 'Ruta nije aktivna' end,
             case when not (dd.dow = any (r.days)) then 'Ne vozi taj dan' end,
             case when exists (select 1 from public.route_cancellations c
                               where c.route_id = r.id and c.ride_date = explain_routes.ride_date)
                  then 'Vozač je otkazao taj dan' end,
             case when mr.st = 'declined' then 'Vozač je odbio tvoj zahtjev' end,
             case when mr.st = 'expired' then 'Vozač nije odgovorio na tvoj zahtjev' end,
             case when a.route_id is null then 'Vozi u suprotnom smjeru' end,
             case when b.w > s.max_walk_m then
               format('Ukrcaj je %s od tebe (najviše %s)', public.fmt_dist(b.w), public.fmt_dist(s.max_walk_m)) end,
             case when a.w > s.max_walk_m then
               format('Iskrcaj je %s od cilja (najviše %s)', public.fmt_dist(a.w), public.fmt_dist(s.max_walk_m)) end,
             case when abs(r.dep_min + b.offset_min - time_min) > s.max_diff_min then
               format('Polazak %s je %s min od tvog vremena (najviše %s)',
                      public.fmt_hm(r.dep_min + b.offset_min), abs(r.dep_min + b.offset_min - time_min), s.max_diff_min) end,
             -- my own accepted seat is not a reason to hide the ride from me
             case when public.free_seats(r.id, explain_routes.ride_date) < 1 and mr.st is distinct from 'accepted'
                  then 'Nema slobodnih mjesta' end
           ], null) as why
    from public.routes r
    join public.profiles p on p.id = r.owner_id
    join b on b.route_id = r.id
    left join a on a.route_id = r.id
    left join mr on mr.route_id = r.id
    cross join s
    cross join dd
  )
  select x.id, x.display_name, x.rating, x.rides, x.car, x.price_cents, x.seats,
         x.board_name, x.alight_name, x.bw, x.aw, x.bt, x.diff, x.bseq, x.aseq, x.req,
         cardinality(x.why) = 0, x.why
  from x
  order by cardinality(x.why) > 0, x.bw + coalesce(x.aw, 0), abs(x.diff), x.price_cents, x.id
$$;

create function public.match_routes(
  from_lat double precision,
  from_lng double precision,
  to_lat   double precision,
  to_lng   double precision,
  ride_date date,
  time_min int,
  relaxed  boolean default false
)
returns table (
  route_id       text,
  owner_name     text,
  rating         numeric,
  rides          int,
  car            text,
  price_cents    int,
  seats          int,
  board_stop     text,
  alight_stop    text,
  walk_board_m   int,
  walk_alight_m  int,
  board_min      int,
  diff_min       int,
  board_seq      int,
  alight_seq     int,
  request_status text
)
language sql stable security definer
set search_path = public, extensions
as $$
  select e.route_id, e.owner_name, e.rating, e.rides, e.car, e.price_cents, e.seats,
         e.board_stop, e.alight_stop, e.walk_board_m, e.walk_alight_m, e.board_min, e.diff_min,
         e.board_seq, e.alight_seq, e.request_status
  from public.explain_routes(from_lat, from_lng, to_lat, to_lng, ride_date, time_min, relaxed) e
  where e.shown
  order by e.walk_board_m + e.walk_alight_m, abs(e.diff_min), e.price_cents, e.route_id
$$;

revoke all on function public.explain_routes(double precision, double precision, double precision, double precision, date, int, boolean) from public, anon;
revoke all on function public.match_routes(double precision, double precision, double precision, double precision, date, int, boolean) from public, anon;
grant execute on function public.explain_routes(double precision, double precision, double precision, double precision, date, int, boolean) to authenticated;
grant execute on function public.match_routes(double precision, double precision, double precision, double precision, date, int, boolean) to authenticated;

-- Ask for one seat. Stops come from the search result; the database checks them.
create function public.request_ride(route_id text, ride_date date, board_seq int, alight_seq int)
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  me uuid := public.my_profile_id();
  r public.routes;
  bmin int;
  prev public.ride_requests;
  new_id uuid;
begin
  if me is null then
    raise exception 'Prvo spremi svoj profil.';
  end if;
  perform public.expire_requests();

  select * into r from public.routes x where x.id = request_ride.route_id;
  if not found or not r.active then
    raise exception 'Vožnja više nije dostupna.';
  end if;
  if r.owner_id = me then
    raise exception 'Ne možeš poslati zahtjev za svoju rutu.';
  end if;
  if request_ride.ride_date < public.today_zg()
     or request_ride.ride_date > public.today_zg() + (select days_ahead from public.request_settings()) then
    raise exception 'Zahtjev možeš poslati za sljedeća dva tjedna.';
  end if;
  if not ((extract(isodow from request_ride.ride_date)::int - 1) = any (r.days)) then
    raise exception 'Ruta taj dan ne vozi.';
  end if;
  if exists (select 1 from public.route_cancellations c where c.route_id = r.id and c.ride_date = request_ride.ride_date) then
    raise exception 'Vozač je otkazao taj dan.';
  end if;

  select r.dep_min + s.offset_min into bmin
  from public.route_stops s where s.route_id = r.id and s.seq = request_ride.board_seq;
  if bmin is null or request_ride.alight_seq <= request_ride.board_seq
     or not exists (select 1 from public.route_stops s where s.route_id = r.id and s.seq = request_ride.alight_seq) then
    raise exception 'Ukrcaj i iskrcaj nisu točke te rute.';
  end if;
  if public.ride_start(request_ride.ride_date, bmin) <= now() then
    raise exception 'Ta vožnja je već krenula.';
  end if;

  select * into prev from public.ride_requests q
  where q.route_id = r.id and q.ride_date = request_ride.ride_date and q.passenger_id = me;
  if found and prev.status in ('pending', 'accepted') then
    raise exception 'Već imaš zahtjev za tu vožnju.';
  end if;
  if found and prev.status <> 'cancelled' then
    raise exception 'Za tu vožnju ne možeš ponovno poslati zahtjev.';
  end if;
  if exists (select 1 from public.ride_requests q where q.passenger_id = me and q.status = 'pending') then
    raise exception 'Već čekaš odgovor na jedan zahtjev.';
  end if;
  if public.free_seats(r.id, request_ride.ride_date) < 1 then
    raise exception 'Nema slobodnih mjesta.';
  end if;

  if prev.id is not null then
    -- asking again after cancelling it myself
    update public.ride_requests q
    set board_seq = request_ride.board_seq, alight_seq = request_ride.alight_seq, board_min = bmin,
        status = 'pending', created_at = now(), expires_at = public.request_deadline(now(), request_ride.ride_date, bmin),
        decided_at = null, seen = true
    where q.id = prev.id
    returning q.id into new_id;
  else
    insert into public.ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, expires_at)
    values (r.id, request_ride.ride_date, me, request_ride.board_seq, request_ride.alight_seq, bmin,
            public.request_deadline(now(), request_ride.ride_date, bmin))
    returning id into new_id;
  end if;
  return new_id;
end
$$;

-- My requests: waiting and confirmed rides from today on, and answers I have not seen.
-- The plate is shown only for an accepted request.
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
  simulated    boolean   -- the driver is made up: the test panel may answer
)
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  perform public.expire_requests();
  return query
  select q.id, q.route_id, q.ride_date, q.status, q.seen, q.expires_at,
         bs.name, als.name, q.board_min, p.display_name, p.rating, p.rides, r.car,
         case when q.status = 'accepted' then r.plate end,
         r.price_cents, p.auth_user_id is null
  from public.ride_requests q
  join public.routes r on r.id = q.route_id
  join public.profiles p on p.id = r.owner_id
  join public.route_stops bs on bs.route_id = q.route_id and bs.seq = q.board_seq
  join public.route_stops als on als.route_id = q.route_id and als.seq = q.alight_seq
  where q.passenger_id = public.my_profile_id()
    and q.status <> 'cancelled'
    and (not q.seen or (q.status in ('pending', 'accepted') and q.ride_date >= public.today_zg()))
  order by q.ride_date, q.board_min;
end
$$;

-- Cancel my waiting request or my confirmed ride, until it leaves. The seat is freed.
create function public.cancel_request(request_id uuid)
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
  if public.ride_start(q.ride_date, q.board_min) <= now() then
    raise exception 'Vožnja je već krenula.';
  end if;
  update public.ride_requests set status = 'cancelled', decided_at = now(), seen = true where id = q.id;
end
$$;

-- I have seen the answer to my request.
create function public.mark_seen(request_id uuid)
returns void
language sql security definer
set search_path = public
as $$
  update public.ride_requests q set seen = true
  where q.id = mark_seen.request_id and q.passenger_id = public.my_profile_id()
$$;

-- Test panel "Simuliraj vozača": a made-up driver answers my waiting request.
-- outcome: 'accept', 'decline' or 'expire'. Never for a real driver.
create function public.sim_driver_decide(request_id uuid, outcome text)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  q public.ride_requests;
begin
  select * into q from public.ride_requests x where x.id = sim_driver_decide.request_id;
  if not found or q.passenger_id is distinct from public.my_profile_id() then
    raise exception 'Zahtjev nije tvoj.';
  end if;
  if exists (select 1 from public.routes r join public.profiles p on p.id = r.owner_id
             where r.id = q.route_id and p.auth_user_id is not null) then
    raise exception 'Testna ploča radi samo s izmišljenim vozačima.';
  end if;
  perform public.settle_request(q.id, outcome);
end
$$;

revoke all on function public.request_ride(text, date, int, int) from public, anon;
revoke all on function public.my_requests() from public, anon;
revoke all on function public.cancel_request(uuid) from public, anon;
revoke all on function public.mark_seen(uuid) from public, anon;
revoke all on function public.sim_driver_decide(uuid, text) from public, anon;
grant execute on function public.request_ride(text, date, int, int) to authenticated;
grant execute on function public.my_requests() to authenticated;
grant execute on function public.cancel_request(uuid) to authenticated;
grant execute on function public.mark_seen(uuid) to authenticated;
grant execute on function public.sim_driver_decide(uuid, text) to authenticated;
