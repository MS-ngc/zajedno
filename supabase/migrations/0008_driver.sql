-- Slice 3c: the driver side (SPEC-slice-3.md). A signed-in user publishes routes,
-- lists their own, switches them on and off and cancels single dates.
-- Tables stay closed to the API; everything goes through these functions.

alter table public.routes
  alter column id set default gen_random_uuid()::text,
  add column created_at timestamptz not null default now();

-- Straight-line distance in metres (sphere, R = 6371 km), no walking factor.
create function public.dist_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql immutable
as $$
  select 2 * 6371000 * asin(sqrt(
    sin(radians(lat2 - lat1) / 2) ^ 2
    + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lng2 - lng1) / 2) ^ 2))
$$;

-- Position of a point along the line from b to a: 0 at b, 1 at a, and its distance
-- from the line in metres. Flat approximation for Zagreb, as in the prototype (midCands).
create function public.along(b_lat double precision, b_lng double precision,
                             a_lat double precision, a_lng double precision,
                             lat double precision, lng double precision,
                             out t double precision, out off_m double precision)
language sql immutable
as $$
  with k as (select cos(radians(45.8)) * 111320 as kx, 110574.0 as ky),
  v as (
    select (a_lng - b_lng) * kx as ax, (a_lat - b_lat) * ky as ay,
           (lng - b_lng) * kx as x, (lat - b_lat) * ky as y
    from k
  ),
  p as (select ax, ay, x, y, (x * ax + y * ay) / greatest(ax * ax + ay * ay, 1) as tt from v)
  select tt, sqrt((x - least(1, greatest(0, tt)) * ax) ^ 2 + (y - least(1, greatest(0, tt)) * ay) ^ 2)
  from p
$$;

create function public.my_profile_id()
returns uuid
language sql stable
as $$
  select id from public.profiles where auth_user_id = auth.uid()
$$;

-- Publish a route. points: [{name, lat, lng}, ...] from boarding to alighting, with
-- optional stops in between. return_dep_min not null also publishes the way back.
-- Returns the ids of the new routes. Messages are shown to the user as they are.
create function public.publish_route(
  points         jsonb,
  days           int[],
  dep_min        int,
  return_dep_min int,
  seats          int,
  price_cents    int
)
returns setof text
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  me     public.profiles;
  n      int := jsonb_array_length(coalesce(points, '[]'::jsonb));
  b      jsonb;
  a      jsonb;
  total  int;
  fwd    text;
  back   text;
  pts    jsonb;
  active_now int;
begin
  select * into me from public.profiles where auth_user_id = auth.uid();
  if me.id is null then raise exception 'Prvo spremi svoj profil.'; end if;
  if me.car is null then raise exception 'Za objavu rute dodaj auto u profilu.'; end if;

  if n < 2 or n > 6 then raise exception 'Ruta mora imati od 2 do 6 točaka.'; end if;
  if exists (
    select 1 from jsonb_array_elements(points) p
    where char_length(btrim(coalesce(p ->> 'name', ''))) not between 1 and 60
       or (p ->> 'lat') is null or (p ->> 'lng') is null
       or (p ->> 'lat')::double precision not between 42.3 and 46.6
       or (p ->> 'lng')::double precision not between 13.4 and 19.5
  ) then raise exception 'Svaka točka mora imati ime i biti u Hrvatskoj.'; end if; -- a box around Croatia, not the border

  b := points -> 0;
  a := points -> (n - 1);
  if public.dist_m((b ->> 'lat')::float8, (b ->> 'lng')::float8, (a ->> 'lat')::float8, (a ->> 'lng')::float8) < 1000 then
    raise exception 'Ukrcaj i iskrcaj moraju biti barem 1 km jedan od drugog.';
  end if;

  if days is null or cardinality(days) = 0 then raise exception 'Odaberi barem jedan dan.'; end if;
  if exists (select 1 from unnest(days) d where d not between 0 and 6) then raise exception 'Neispravan dan.'; end if;
  if dep_min is null or dep_min not between 0 and 1439
     or (return_dep_min is not null and return_dep_min not between 0 and 1439) then
    raise exception 'Neispravno vrijeme polaska.';
  end if;
  if seats is null or seats not between 1 and 4 then raise exception 'Slobodnih mjesta može biti od 1 do 4.'; end if;
  if price_cents is null or price_cents not between 100 and 400 or price_cents % 50 <> 0 then
    raise exception 'Cijena mora biti od 1,00 do 4,00 €, u koracima od 0,50 €.';
  end if;

  select count(*) into active_now from public.routes r where r.owner_id = me.id and r.active;
  if active_now + (case when return_dep_min is null then 1 else 2 end) > 10 then
    raise exception 'Možeš imati najviše 10 aktivnih ruta. Isključi neku od postojećih.';
  end if;

  -- Estimated driving time, as in the prototype: 1.3 x straight line at 30 km/h, at least 8 min.
  total := greatest(8, round(public.dist_m((b ->> 'lat')::float8, (b ->> 'lng')::float8,
                                           (a ->> 'lat')::float8, (a ->> 'lng')::float8) * 1.3 / 500)::int);

  -- Each point with its position along the line (0 = boarding, 1 = alighting).
  pts := (
    select jsonb_agg(jsonb_build_object(
      'ord', i - 1, 'name', btrim(p ->> 'name'), 'lat', (p ->> 'lat')::float8, 'lng', (p ->> 'lng')::float8,
      't', case when i = 1 then 0 when i = n then 1
                else least(0.99, greatest(0.01, (public.along((b ->> 'lat')::float8, (b ->> 'lng')::float8,
                       (a ->> 'lat')::float8, (a ->> 'lng')::float8, (p ->> 'lat')::float8, (p ->> 'lng')::float8)).t)) end))
    from jsonb_array_elements(points) with ordinality as e(p, i)
  );

  insert into public.routes (owner_id, car, plate, days, dep_min, seats, price_cents)
  values (me.id, me.car, me.plate, (select array_agg(distinct d order by d) from unnest(days) d), dep_min, seats, price_cents)
  returning id into fwd;
  insert into public.route_stops (route_id, seq, name, geog, offset_min)
  select fwd, row_number() over (order by t, ord) - 1, name,
         st_setsrid(st_makepoint(lng, lat), 4326)::geography, round(total * t)::int
  from jsonb_to_recordset(pts) as x(ord int, name text, lat float8, lng float8, t float8);
  return next fwd;

  if return_dep_min is not null then
    insert into public.routes (owner_id, car, plate, days, dep_min, seats, price_cents)
    values (me.id, me.car, me.plate, (select array_agg(distinct d order by d) from unnest(days) d), return_dep_min, seats, price_cents)
    returning id into back;
    insert into public.route_stops (route_id, seq, name, geog, offset_min)
    select back, row_number() over (order by t desc, ord desc) - 1, name,
           st_setsrid(st_makepoint(lng, lat), 4326)::geography, round(total * (1 - t))::int
    from jsonb_to_recordset(pts) as x(ord int, name text, lat float8, lng float8, t float8);
    return next back;
  end if;
end
$$;

-- My routes, newest first, with stops and the cancelled dates from today on.
create function public.my_routes()
returns table (
  id          text,
  car         text,
  plate       text,
  days        int[],
  dep_min     int,
  seats       int,
  price_cents int,
  active      boolean,
  stops       jsonb,
  cancelled   date[]
)
language sql stable security definer
set search_path = public, extensions
as $$
  select r.id, r.car, r.plate, r.days, r.dep_min, r.seats, r.price_cents, r.active,
         (select jsonb_agg(jsonb_build_object('seq', s.seq, 'name', s.name, 'offset_min', s.offset_min,
                                              'lat', st_y(s.geog::geometry), 'lng', st_x(s.geog::geometry)) order by s.seq)
          from public.route_stops s where s.route_id = r.id),
         coalesce((select array_agg(c.ride_date order by c.ride_date) from public.route_cancellations c
                   where c.route_id = r.id and c.ride_date >= current_date), '{}')
  from public.routes r
  where r.owner_id = public.my_profile_id()
  order by r.created_at desc, r.dep_min
$$;

create function public.set_route_active(route_id text, active boolean)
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
end
$$;

-- Cancel one date the route drives, from today up to 13 days ahead.
create function public.cancel_ride_day(route_id text, ride_date date)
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
end
$$;

create function public.restore_ride_day(route_id text, ride_date date)
returns void
language plpgsql volatile security definer
set search_path = public, extensions
as $$
begin
  if not exists (select 1 from public.routes r where r.id = restore_ride_day.route_id and r.owner_id = public.my_profile_id()) then
    raise exception 'Ruta nije tvoja.';
  end if;
  delete from public.route_cancellations c
  where c.route_id = restore_ride_day.route_id and c.ride_date = restore_ride_day.ride_date;
end
$$;

-- Existing pickup points of active routes near a place, nearest first, with walking
-- distance as in the search. Names and coordinates only: no driver, no plate.
create function public.stop_candidates(lat double precision, lng double precision, max_m int default 1000)
returns table (name text, lat double precision, lng double precision, walk_m int)
language sql stable security definer
set search_path = public, extensions
as $$
  with here as (select st_setsrid(st_makepoint(stop_candidates.lng, stop_candidates.lat), 4326)::geography as g),
  s as (
    select distinct on (rs.name) rs.name, rs.geog, public.walk_m(here.g, rs.geog) as w
    from public.route_stops rs
    join public.routes r on r.id = rs.route_id and r.active
    cross join here
    order by rs.name, public.walk_m(here.g, rs.geog)
  )
  select s.name, st_y(s.geog::geometry), st_x(s.geog::geometry), s.w
  from s where s.w <= max_m
  order by s.w, s.name
  limit 3
$$;

-- Existing pickup points along the straight line between boarding and alighting:
-- within 700 m of the line, not at either end, up to 4, in driving order (prototype midCands).
create function public.stops_along(b_lat double precision, b_lng double precision,
                                   a_lat double precision, a_lng double precision)
returns table (name text, lat double precision, lng double precision)
language sql stable security definer
set search_path = public, extensions
as $$
  with s as (
    select distinct on (rs.name) rs.name, st_y(rs.geog::geometry) as lat, st_x(rs.geog::geometry) as lng
    from public.route_stops rs
    join public.routes r on r.id = rs.route_id and r.active
    order by rs.name, rs.route_id, rs.seq
  ),
  p as (select s.*, (public.along(b_lat, b_lng, a_lat, a_lng, s.lat, s.lng)).* from s)
  select p.name, p.lat, p.lng from p
  where p.off_m <= 700 and p.t > 0.08 and p.t < 0.92
  order by p.t
  limit 4
$$;

revoke all on function public.dist_m(float8, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.along(float8, float8, float8, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.my_profile_id() from public, anon, authenticated;
revoke all on function public.publish_route(jsonb, int[], int, int, int, int) from public, anon;
revoke all on function public.my_routes() from public, anon;
revoke all on function public.set_route_active(text, boolean) from public, anon;
revoke all on function public.cancel_ride_day(text, date) from public, anon;
revoke all on function public.restore_ride_day(text, date) from public, anon;
revoke all on function public.stop_candidates(float8, float8, int) from public, anon;
revoke all on function public.stops_along(float8, float8, float8, float8) from public, anon;
grant execute on function public.publish_route(jsonb, int[], int, int, int, int) to authenticated;
grant execute on function public.my_routes() to authenticated;
grant execute on function public.set_route_active(text, boolean) to authenticated;
grant execute on function public.cancel_ride_day(text, date) to authenticated;
grant execute on function public.restore_ride_day(text, date) to authenticated;
grant execute on function public.stop_candidates(float8, float8, int) to authenticated;
grant execute on function public.stops_along(float8, float8, float8, float8) to authenticated;
