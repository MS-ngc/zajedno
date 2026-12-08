# Zajedno

Carpooling to work in Zagreb. Runs locally with one real user; see `CLAUDE.md` and `ROADMAP.md`.
Slices: `SPEC-slice-1.md` (matching), `SPEC-slice-2.md` (sign-in and profile).

## Tests (no Supabase needed)

```
npm install
npm test
```

The tests load the migrations and `seed.sql` into an in-process Postgres + PostGIS (PGlite),
with a small test-only stand-in for Supabase's `auth` schema (`tests/db.ts`).

## Supabase

1. Create a free project on supabase.com.
2. Copy `.env.example` to `.env` and fill in (never commit `.env`):
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key): Project Settings > API.
   - `DATABASE_URL`: Connect > Session pooler URI, with your database password.
3. `npm run db:push` loads the migrations and the seed (`-- --reset` rebuilds the app tables;
   accounts in Authentication stay, profiles have to be filled in again in the app).
   After a new migration, `npm run db:push -- --from=0005` applies only migrations 0005
   and later and keeps all data, without the seed.
4. Account: Authentication > Users > Add user > Create new user, with "Auto Confirm User".
   Then turn off "Allow new users to sign up" (Authentication > Sign In / Providers).
5. `npm run check:remote` asks for that e-mail and password (not saved) and checks access
   and the searches from `expected.json` on Supabase.
6. `npm run dev`: app on http://localhost:5173 and on your network address (for the phone).

## Where things are

- `supabase/migrations/`: tables, access rules (RLS and grants), matching functions, profiles.
- `tests/`: matching (`expected.json`) and access per user.
- `src/App.tsx`: sign-in and profile flow; `src/Auth.tsx`: login and profile screens;
  `src/Rides.tsx`: search and results.
