-- Slice 2: profiles, sign-in and access per user (SPEC-slice-2.md).

create table public.profiles (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete cascade, -- null for seeded people
  display_name text not null check (char_length(display_name) between 2 and 40),
  rating       numeric check (rating between 1 and 5),                    -- null until rated
  rides        int not null default 0 check (rides >= 0),
  car          text check (char_length(car) <= 60),
  plate        text check (char_length(plate) <= 12),
  created_at   timestamptz not null default now(),
  check ((car is null) = (plate is null))
);

-- Trim input, store plates in capitals, treat blank as empty.
create or replace function public.profiles_normalize()
returns trigger language plpgsql
as $$
begin
  new.display_name := btrim(new.display_name);
  new.car := nullif(btrim(new.car), '');
  new.plate := nullif(upper(btrim(new.plate)), '');
  return new;
end
$$;
create trigger profiles_normalize before insert or update on public.profiles
  for each row execute function public.profiles_normalize();

-- Rating and ride count belong to the person, not the route.
alter table public.routes
  add column owner_id uuid not null references public.profiles (id),
  drop column owner_name,
  drop column rating,
  drop column rides;

-- Access: nothing without signing in.
alter table public.profiles enable row level security;
revoke all on public.addresses, public.routes, public.route_stops, public.profiles from anon, authenticated;
grant select on public.addresses to authenticated;
drop policy "addresses are readable" on public.addresses;
create policy "addresses are readable when signed in" on public.addresses
  for select to authenticated using (true);

-- A user sees and edits only their own profile, and cannot set rating or rides.
grant select on public.profiles to authenticated;
grant insert (auth_user_id, display_name, car, plate) on public.profiles to authenticated;
grant update (display_name, car, plate) on public.profiles to authenticated;
create policy "own profile is readable" on public.profiles
  for select to authenticated using (auth_user_id = auth.uid());
create policy "own profile can be created" on public.profiles
  for insert to authenticated with check (auth_user_id = auth.uid());
create policy "own profile can be changed" on public.profiles
  for update to authenticated using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());

-- Search now reads names and ratings from profiles and hides the user's own routes.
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
    select distinct on (rs.route_id) rs.route_id, rs.name,
           public.walk_m(d.geog, rs.geog) as w
    from public.route_stops rs
    join b on b.route_id = rs.route_id and rs.seq > b.seq
    cross join d
    order by rs.route_id, public.walk_m(d.geog, rs.geog), rs.seq
  ),
  x as (
    select r.id, p.display_name, p.rating, p.rides, r.car, r.price_cents, r.seats,
           b.name as board_name, a.name as alight_name, b.w as bw, a.w as aw,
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
         x.board_name, x.alight_name, x.bw, x.aw, x.bt, x.diff,
         cardinality(x.why) = 0, x.why
  from x
  order by cardinality(x.why) > 0, x.bw + coalesce(x.aw, 0), abs(x.diff), x.price_cents, x.id
$$;

-- Search only for signed-in users.
revoke all on function public.explain_routes(text, text, int, int, boolean, text[]) from public, anon;
revoke all on function public.match_routes(text, text, int, int, boolean, text[]) from public, anon;
grant execute on function public.explain_routes(text, text, int, int, boolean, text[]) to authenticated;
grant execute on function public.match_routes(text, text, int, int, boolean, text[]) to authenticated;
