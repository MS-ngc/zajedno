-- Explicit table privileges for the public API roles. New Supabase projects no
-- longer grant SELECT by default, but do grant TRUNCATE, which row level
-- security does not cover. State the intended access instead of relying on defaults.
revoke all on public.addresses, public.routes, public.route_stops from anon, authenticated;
grant select on public.addresses to anon, authenticated;
