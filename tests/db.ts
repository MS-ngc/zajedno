// In-process Postgres + PostGIS (PGlite) loaded with the same migration and seed
// that go to Supabase. Lets the matching tests run without Docker or network.
import { PGlite } from '@electric-sql/pglite'
import { postgis } from '@electric-sql/pglite-postgis'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { postgis } })
  // Supabase roles the migration grants to; they exist on Supabase but not in PGlite.
  await db.exec(`create role anon; create role authenticated;`)
  const dir = join(root, 'supabase', 'migrations')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, f), 'utf8'))
  }
  await db.exec(`set search_path = public, extensions;`)
  await db.exec(readFileSync(join(root, 'seed.sql'), 'utf8'))
  return db
}
