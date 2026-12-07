-- Slice 1: addresses, routes, stops. Tables match seed.sql.
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create table public.addresses (
  key  text primary key,
  name text not null,
  geog extensions.geography(point) not null
);

create table public.routes (
  id          text primary key,
  owner_name  text    not null,
  rating      numeric not null,
  rides       int     not null default 0,
  car         text    not null,
  plate       text    not null,
  days        int[]   not null,            -- 0 = Monday ... 6 = Sunday
  dep_min     int     not null,            -- minutes after midnight, departure from the first stop
  seats       int     not null check (seats >= 0),
  price_cents int     not null check (price_cents between 100 and 400),
  active      boolean not null default true
);

create table public.route_stops (
  route_id   text not null references public.routes (id) on delete cascade,
  seq        int  not null,
  name       text not null,
  geog       extensions.geography(point) not null,
  offset_min int  not null,                -- minutes after departure from the first stop
  primary key (route_id, seq)
);

-- Addresses are public test data. Routes and stops are read only through the
-- security definer functions below, so plates and raw stops stay private.
alter table public.addresses   enable row level security;
alter table public.routes      enable row level security;
alter table public.route_stops enable row level security;
create policy "addresses are readable" on public.addresses for select to anon, authenticated using (true);
