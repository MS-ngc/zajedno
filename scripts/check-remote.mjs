// Checks hosted Supabase the way the app uses it. Usage: npm run check:remote
// - Not signed in: nothing is readable.
// - Signed in (asks for e-mail and password here; they are not saved anywhere):
//   the searches from expected.json give the expected results, and routes
//   (with plates) are not readable directly.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createClient } from '@supabase/supabase-js'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = process.env
if (!url || !key) {
  console.error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set in .env.')
  process.exit(1)
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s) }
    rl.question(question, (answer) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      resolve(answer)
    })
  })
}

let failed = 0
const report = (ok, text) => {
  if (!ok) failed++
  console.log(`${ok ? 'ok      ' : 'PROBLEM '} ${text}`)
}

// 1. Not signed in
const anon = createClient(url, key, { auth: { persistSession: false } })
const a1 = await anon.from('addresses').select('key')
report(!!a1.error || a1.data.length === 0, 'not signed in: addresses are not readable')
const a2 = await anon.rpc('match_routes', {
  from_lat: 45.801, from_lng: 15.9545, to_lat: 45.8, to_lng: 16.008, ride_date: '2027-01-04', time_min: 450,
})
report(!!a2.error, 'not signed in: search is refused')

// 2. Signed in
const email = await ask('E-mail: ')
const password = await ask('Lozinka (ne prikazuje se): ', true)
const supabase = createClient(url, key, { auth: { persistSession: false } })
const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
if (signInError) {
  console.error(`Prijava nije uspjela: ${signInError.message}`)
  process.exit(1)
}

const searches = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'expected.json'), 'utf8'))
const toMin = (t) => t.split(':').map(Number).reduce((h, m) => h * 60 + m)
// expected.json gives a weekday (0 = Monday); use the week of Monday 4 January 2027.
const dateOf = (day) => `2027-01-0${4 + day}`
const { data: tests, error: testsError } = await supabase.rpc('test_addresses')
report(!testsError && tests.length === 10, 'signed in: 10 test addresses with coordinates')
const pt = Object.fromEntries((tests ?? []).map((t) => [t.key, t]))
for (const s of searches) {
  const { data, error } = await supabase.rpc('match_routes', {
    from_lat: pt[s.from]?.lat, from_lng: pt[s.from]?.lng, to_lat: pt[s.to]?.lat, to_lng: pt[s.to]?.lng, ride_date: dateOf(s.day), time_min: toMin(s.time), relaxed: s.relaxed,
  })
  if (error) {
    report(false, `search ${s.id}: ${error.message}`)
    continue
  }
  const got = data.map((r) => ({
    route: r.route_id, owner: r.owner_name, board: r.board_stop, alight: r.alight_stop,
    walk_board_m: r.walk_board_m, walk_alight_m: r.walk_alight_m,
    board_time: r.board_min, diff_min: r.diff_min, price_eur: r.price_cents / 100,
  }))
  report(JSON.stringify(got) === JSON.stringify(s.results), `search ${s.id} (${got.map((r) => r.owner).join(', ') || 'no rides'})`)
}

const direct = await supabase.from('routes').select('plate')
report(!!direct.error || direct.data.length === 0, 'signed in: routes and plates are not readable directly')
const profiles = await supabase.from('profiles').select('display_name')
report(!profiles.error && profiles.data.length <= 1, `signed in: only your own profile is readable (${profiles.data?.length ?? 0} row)`)

await supabase.auth.signOut()
process.exit(failed ? 1 : 0)
