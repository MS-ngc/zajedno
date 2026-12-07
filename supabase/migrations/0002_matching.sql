-- Matching rules from SPEC-slice-1.md. All numbers live in match_settings().

create or replace function public.match_settings(relaxed boolean default false)
returns table (walk_factor double precision, walk_round_m int, max_walk_m int, max_diff_min int)
language sql immutable
as $$
  select 1.2,                                   -- straight-line distance x 1.2 as a street estimate
         10,                                    -- walk is rounded to 10 m
         case when relaxed then 1000 else 500 end, -- max walk to boarding and from alighting stop
         case when relaxed then 30 else 15 end     -- max difference from the wanted time, minutes
$$;

-- Walking distance in metres. Great-circle distance on a sphere (R = 6371 km),
-- the same formula as the prototype, so results match expected.json to the metre.
create or replace function public.walk_m(a extensions.geography, b extensions.geography)
returns int
language sql immutable
set search_path = public, extensions
as $$
  with p as (
    select radians(st_y(b::geometry) - st_y(a::geometry)) as dlat,
           radians(st_x(b::geometry) - st_x(a::geometry)) as dlng,
           radians(st_y(a::geometry)) as lat1,
           radians(st_y(b::geometry)) as lat2
  ), d as (
    select 2 * 6371000 * asin(sqrt(sin(dlat / 2) ^ 2 + cos(lat1) * cos(lat2) * sin(dlng / 2) ^ 2)) as m
    from p
  )
  select (round((d.m * s.walk_factor / s.walk_round_m)::numeric) * s.walk_round_m)::int
  from d, public.match_settings(false) s
$$;

-- "620 m" or "1,2 km", as in the prototype.
create or replace function public.fmt_dist(m int)
returns text language sql immutable
as $$
  select case when m >= 1000 then replace(to_char(m / 1000.0, 'FM9990.0'), '.', ',') || ' km'
              else m || ' m' end
$$;

-- "7:30"
create or replace function public.fmt_hm(minutes int)
returns text language sql immutable
as $$ select (minutes / 60) || ':' || lpad((minutes % 60)::text, 2, '0') $$;

-- Every route with the stops it would use and the reasons it is not shown.
-- Shown rides come first, in ranking order.
create or replace function public.explain_routes(
  from_key text,
  to_key   text,
  day      int,
  time_min int,
  relaxed  boolean default false,
  declined text[]  default '{}'
)
returns table (
  route_id      text,
  owner_name    text,
  rating        numeric,
  rides         int,
  car           text,
  price_cents   int,
  seats         int,
  board_stop    text,
  alight_stop   text,
  walk_board_m  int,
  walk_alight_m int,
  board_min     int,
  diff_min      int,
  shown         boolean,
  reasons       text[]
)
language sql stable security definer
set search_path = public, extensions
as $$
  with s as (select * from public.match_settings(relaxed)),
  o as (select geog from public.addresses where key = from_key),
  d as (select geog from public.addresses where key = to_key),
  -- boarding: the stop nearest the start (first one on a tie)
  b as (
    select distinct on (rs.route_id) rs.route_id, rs.seq, rs.name, rs.offset_min,
           public.walk_m(o.geog, rs.geog) as w
    from public.route_stops rs cross join o
    order by rs.route_id, public.walk_m(o.geog, rs.geog), rs.seq
  ),
  -- alighting: the stop nearest the destination, after the boarding stop
  a as (
    select distinct on (rs.route_id) rs.route_id, rs.name,
           public.walk_m(d.geog, rs.geog) as w
    from public.route_stops rs
    join b on b.route_id = rs.route_id and rs.seq > b.seq
    cross join d
    order by rs.route_id, public.walk_m(d.geog, rs.geog), rs.seq
  ),
  x as (
    select r.*, b.name as board_name, a.name as alight_name, b.w as bw, a.w as aw,
           r.dep_min + b.offset_min as bt,
           r.dep_min + b.offset_min - time_min as diff,
           array_remove(array[
             case when not r.active then 'Ruta nije aktivna' end,
             case when not (day = any (r.days)) then 'Ne vozi taj dan' end,
             case when r.id = any (declined) then 'Vozač je odbio tvoj zahtjev' end,
             case when a.route_id is null then 'Vozi u suprotnom smjeru' end,
             case when b.w > s.max_walk_m then
               format('Ukrcaj je %s od tebe (najviše %s)', public.fmt_dist(b.w), public.fmt_dist(s.max_walk_m)) end,
             case when a.w > s.max_walk_m then
               format('Iskrcaj je %s od cilja (najviše %s)', public.fmt_dist(a.w), public.fmt_dist(s.max_walk_m)) end,
             case when abs(r.dep_min + b.offset_min - time_min) > s.max_diff_min then
               format('Polazak %s je %s min od tvog vremena (najviše %s)',
                      public.fmt_hm(r.dep_min + b.offset_min), abs(r.dep_min + b.offset_min - time_min), s.max_diff_min) end,
             case when r.seats < 1 then 'Nema slobodnih mjesta' end
           ], null) as why
    from public.routes r
    join b on b.route_id = r.id
    left join a on a.route_id = r.id
    cross join s
  )
  select x.id, x.owner_name, x.rating, x.rides, x.car, x.price_cents, x.seats,
         x.board_name, x.alight_name, x.bw, x.aw, x.bt, x.diff,
         cardinality(x.why) = 0, x.why
  from x
  order by cardinality(x.why) > 0, x.bw + coalesce(x.aw, 0), abs(x.diff), x.price_cents, x.id
$$;

-- Rides shown to the passenger. Ranking: total walk, then smaller time difference, then lower price.
create or replace function public.match_routes(
  from_key text,
  to_key   text,
  day      int,
  time_min int,
  relaxed  boolean default false,
  declined text[]  default '{}'
)
returns table (
  route_id      text,
  owner_name    text,
  rating        numeric,
  rides         int,
  car           text,
  price_cents   int,
  seats         int,
  board_stop    text,
  alight_stop   text,
  walk_board_m  int,
  walk_alight_m int,
  board_min     int,
  diff_min      int
)
language sql stable security definer
set search_path = public, extensions
as $$
  select e.route_id, e.owner_name, e.rating, e.rides, e.car, e.price_cents, e.seats,
         e.board_stop, e.alight_stop, e.walk_board_m, e.walk_alight_m, e.board_min, e.diff_min
  from public.explain_routes(from_key, to_key, day, time_min, relaxed, declined) e
  where e.shown
  order by e.walk_board_m + e.walk_alight_m, abs(e.diff_min), e.price_cents, e.route_id
$$;

revoke all on function public.explain_routes(text, text, int, int, boolean, text[]) from public;
revoke all on function public.match_routes(text, text, int, int, boolean, text[]) from public;
grant execute on function public.explain_routes(text, text, int, int, boolean, text[]) to anon, authenticated;
grant execute on function public.match_routes(text, text, int, int, boolean, text[]) to anon, authenticated;
