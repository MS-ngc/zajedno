# Zajedno

Carpooling to work in Zagreb. Slice 1: matching on a real database (see `SPEC-slice-1.md`).

## Run locally (no Supabase needed)

```
npm install
npm test        # 7 searches from expected.json + reasons a ride is not shown
npm run dev     # app on http://localhost:5173 and on your network address (for the phone)
```

With `VITE_SUPABASE_URL` empty, `npm run dev` answers the app's database calls from an
in-process Postgres + PostGIS (PGlite) loaded with the same migrations and `seed.sql`.
The tests use the same in-process database.

## Hosted Supabase

1. Create a free project on supabase.com.
2. Copy `.env.example` to `.env` and fill in (never commit `.env`):
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`: Project Settings > API.
   - `DATABASE_URL`: Project Settings > Database > Connection string (URI, session pooler).
3. `npm run db:push` loads the migrations and the seed (`-- --reset` to start over).
4. `npm run check:remote` runs the searches from `expected.json` against Supabase
   through the public key, and checks that routes (with plates) are not readable.
5. `npm run dev` now talks to Supabase.

## Where things are

- `supabase/migrations/0001_init.sql`: tables and row level security.
- `supabase/migrations/0002_matching.sql`: `match_settings` (all limits), `walk_m`,
  `explain_routes` (every route, with reasons), `match_routes` (shown rides, ranked).
- `tests/matching.test.ts`: the checks from `expected.json`.
- `src/`: search and results screen.
