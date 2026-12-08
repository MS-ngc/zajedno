-- Slice 3a: ride on a date (SPEC-slice-3.md). Search takes a date instead of a weekday,
-- a driver can cancel one date, and free seats are counted per date.

create table public.route_cancellations (
  route_id   text not null references public.routes (id) on delete cascade,
  ride_date  date not null,
  created_at timestamptz not null default now(),
  primary key (route_id, ride_date)
);
alter table public.route_cancellations enable row level security;
-- Read and written only through security definer functions (slice 3c).
revoke all on public.route_cancellations from anon, authenticated;

-- Free seats on one date. No requests yet, so this is the car's seats;
-- slice 4 subtracts the accepted requests for that date here.
create function public.free_seats(route_id text, ride_date date)
returns int
language sql stable
set search_path = public
as $$
  select r.seats from public.routes r where r.id = free_seats.route_id
$$;
revoke all on function public.free_seats(text, date) from public, anon, authenticated;

drop function public.match_routes(text, text, int, int, boolean, text[]);
drop function public.explain_routes(text, text, int, int, boolean, text[]);

create function public.explain_routes(
  from_key text,
  to_key   text,
  ride_date date,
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
  dd as (select extract(isodow from explain_routes.ride_date)::int - 1 as dow),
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
    select r.id, p.display_name, p.rating, p.rides, r.car, r.price_cents,
           public.free_seats(r.id, explain_routes.ride_date) as seats,
           b.name as board_name, a.name as alight_name, b.seq as bseq, a.seq as aseq, b.w as bw, a.w as aw,
           r.dep_min + b.offset_min as bt,
           r.dep_min + b.offset_min - time_min as diff,
           array_remove(array[
             case when r.owner_id = (select id from me) then 'Tvoja vlastita ruta' end,
             case when not r.active then 'Ruta nije aktivna' end,
             case when not (dd.dow = any (r.days)) then 'Ne vozi taj dan' end,
             case when exists (select 1 from public.route_cancellations c
                               where c.route_id = r.id and c.ride_date = explain_routes.ride_date)
                  then 'Vozač je otkazao taj dan' end,
             case when r.id = any (declined) then 'Vozač je odbio tvoj zahtjev' end,
             case when a.route_id is null then 'Vozi u suprotnom smjeru' end,
             case when b.w > s.max_walk_m then
               format('Ukrcaj je %s od tebe (najviše %s)', public.fmt_dist(b.w), public.fmt_dist(s.max_walk_m)) end,
             case when a.w > s.max_walk_m then
               format('Iskrcaj je %s od cilja (najviše %s)', public.fmt_dist(a.w), public.fmt_dist(s.max_walk_m)) end,
             case when abs(r.dep_min + b.offset_min - time_min) > s.max_diff_min then
               format('Polazak %s je %s min od tvog vremena (najviše %s)',
                      public.fmt_hm(r.dep_min + b.offset_min), abs(r.dep_min + b.offset_min - time_min), s.max_diff_min) end,
             case when public.free_seats(r.id, explain_routes.ride_date) < 1 then 'Nema slobodnih mjesta' end
           ], null) as why
    from public.routes r
    join public.profiles p on p.id = r.owner_id
    join b on b.route_id = r.id
    left join a on a.route_id = r.id
    cross join s
    cross join dd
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
  ride_date date,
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
  from public.explain_routes(from_key, to_key, ride_date, time_min, relaxed, declined) e
  where e.shown
  order by e.walk_board_m + e.walk_alight_m, abs(e.diff_min), e.price_cents, e.route_id
$$;

revoke all on function public.explain_routes(text, text, date, int, boolean, text[]) from public, anon;
revoke all on function public.match_routes(text, text, date, int, boolean, text[]) from public, anon;
grant execute on function public.explain_routes(text, text, date, int, boolean, text[]) to authenticated;
grant execute on function public.match_routes(text, text, date, int, boolean, text[]) to authenticated;
