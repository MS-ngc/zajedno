// In-process Postgres + PostGIS (PGlite) loaded with the same migrations and seed
// that go to Supabase. Lets the tests run without Docker or network.
import { PGlite } from '@electric-sql/pglite'
import { postgis } from '@electric-sql/pglite-postgis'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')

// Test-only stand-in for the parts of Supabase the migrations rely on: the API
// roles, auth.users and auth.uid(). auth.uid() is defined as on Supabase.
const SUPABASE_STUB = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { postgis } })
  await db.exec(SUPABASE_STUB)
  const dir = join(root, 'supabase', 'migrations')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, f), 'utf8'))
  }
  await db.exec(`set search_path = public, extensions;`)
  await db.exec(readFileSync(join(root, 'seed.sql'), 'utf8'))
  return db
}

/** Runs sql as the API role: anon (no user) or authenticated as the given auth user id. */
export async function as<T = any>(db: PGlite, user: string | null, sql: string, params: unknown[] = []) {
  const claims = user ? JSON.stringify({ sub: user, role: 'authenticated' }) : ''
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims])
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role')
    await db.query(`select set_config('request.jwt.claims', '', false)`)
  }
}
