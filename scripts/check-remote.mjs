// Runs the searches from expected.json against hosted Supabase through the public
// API key, the same way the app does. Usage: npm run check:remote
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = process.env
if (!url || !key) {
  console.error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set in .env.')
  process.exit(1)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })
const searches = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'expected.json'), 'utf8'))
const toMin = (t) => t.split(':').map(Number).reduce((h, m) => h * 60 + m)

let failed = 0
for (const s of searches) {
  const { data, error } = await supabase.rpc('match_routes', {
    from_key: s.from, to_key: s.to, day: s.day, time_min: toMin(s.time), relaxed: s.relaxed,
  })
  if (error) {
    failed++
    console.log(`${s.id}: ERROR ${error.message}`)
    continue
  }
  const got = data.map((r) => ({
    route: r.route_id, owner: r.owner_name, board: r.board_stop, alight: r.alight_stop,
    walk_board_m: r.walk_board_m, walk_alight_m: r.walk_alight_m,
    board_time: r.board_min, diff_min: r.diff_min, price_eur: r.price_cents / 100,
  }))
  const ok = JSON.stringify(got) === JSON.stringify(s.results)
  if (!ok) failed++
  console.log(`${s.id}: ${ok ? 'ok' : 'MISMATCH'} (${got.map((r) => r.owner).join(', ') || 'no rides'})`)
}

// Row level security: routes must not be readable directly with the public key.
const { data: direct } = await supabase.from('routes').select('plate')
const hidden = !direct || direct.length === 0
if (!hidden) failed++
console.log(`routes table hidden from the public key: ${hidden ? 'ok' : 'NO, plates are readable'}`)

process.exit(failed ? 1 : 0)
