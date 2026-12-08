-- Slice 2b: ride details (SPEC-slice-2b.md). Search results carry the stop numbers,
-- and ride_map gives the points for the schematic map.

drop function public.match_routes(text, text, int, int, boolean, text[]);
drop function public.explain_routes(text, text, int, int, boolean, text[]);

create function public.explain_routes(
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
  board_seq     int,
  alight_seq    int,
  shown         boolean,
  reasons       text[]
)
language sql stable security definer
set search_path = public, extensions
as $$
  with s as (select * from public.match_settings(relaxed)),
  me as (select id from public.profiles where auth_user_id = auth.uid()),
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
    select distinct on (rs.route_id) rs.route_id, rs.seq, rs.name,
           public.walk_m(d.geog, rs.geog) as w
    from public.route_stops rs
    join b on b.route_id = rs.route_id and rs.seq > b.seq
    cross join d
    order by rs.route_id, public.walk_m(d.geog, rs.geog), rs.seq
  ),
  x as (
    select r.id, p.display_name, p.rating, p.rides, r.car, r.price_cents, r.seats,
           b.name as board_name, a.name as alight_name, b.seq as bseq, a.seq as aseq, b.w as bw, a.w as aw,
           r.dep_min + b.offset_min as bt,
           r.dep_min + b.offset_min - time_min as diff,
           array_remove(array[
             case when r.owner_id = (select id from me) then 'Tvoja vlastita ruta' end,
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
    join public.profiles p on p.id = r.owner_id
    join b on b.route_id = r.id
    left join a on a.route_id = r.id
    cross join s
  )
  select x.id, x.display_name, x.rating, x.rides, x.car, x.price_cents, x.seats,
         x.board_name, x.alight_name, x.bw, x.aw, x.bt, x.diff, x.bseq, x.aseq,
         cardinality(x.why) = 0, x.why
  from x
  order by cardinality(x.why) > 0, x.bw + coalesce(x.aw, 0), abs(x.diff), x.price_cents, x.id
$$;

create function public.match_routes(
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
  board_seq     int,
  alight_seq    int
)
language sql stable security definer
set search_path = public, extensions
as $$
  select e.route_id, e.owner_name, e.rating, e.rides, e.car, e.price_cents, e.seats,
         e.board_stop, e.alight_stop, e.walk_board_m, e.walk_alight_m, e.board_min, e.diff_min,
         e.board_seq, e.alight_seq
  from public.explain_routes(from_key, to_key, day, time_min, relaxed, declined) e
  where e.shown
  order by e.walk_board_m + e.walk_alight_m, abs(e.diff_min), e.price_cents, e.route_id
$$;

-- Points for the schematic map: the user's start and destination, then every stop
-- of an active route in order. Pickup points are meant to be seen; plates are not here.
create function public.ride_map(route_id text, from_key text, to_key text)
returns table (kind text, seq int, name text, lat double precision, lng double precision)
language sql stable security definer
set search_path = public, extensions
as $$
  select 'from', null::int, a.name, st_y(a.geog::geometry), st_x(a.geog::geometry)
  from public.addresses a where a.key = from_key
  union all
  select 'to', null::int, a.name, st_y(a.geog::geometry), st_x(a.geog::geometry)
  from public.addresses a where a.key = to_key
  union all
  select * from (
    select 'stop', rs.seq, rs.name, st_y(rs.geog::geometry), st_x(rs.geog::geometry)
    from public.route_stops rs
    join public.routes r on r.id = rs.route_id and r.active
    where rs.route_id = ride_map.route_id
    order by rs.seq
  ) s
$$;

revoke all on function public.explain_routes(text, text, int, int, boolean, text[]) from public, anon;
revoke all on function public.match_routes(text, text, int, int, boolean, text[]) from public, anon;
revoke all on function public.ride_map(text, text, text) from public, anon;
grant execute on function public.explain_routes(text, text, int, int, boolean, text[]) to authenticated;
grant execute on function public.match_routes(text, text, int, int, boolean, text[]) to authenticated;
grant execute on function public.ride_map(text, text, text) to authenticated;
