// Applies supabase/migrations/*.sql and seed.sql to the database in DATABASE_URL (.env).
// Usage: npm run db:push            first time, on an empty Supabase project
//        npm run db:push -- --reset      drops the app tables and functions first (auth users stay)
//        npm run db:push -- --from=0005  applies only migrations 0005 and later, keeps data, no seed
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.')
  process.exit(1)
}
const root = join(import.meta.dirname, '..')
const from = process.argv.find((a) => a.startsWith('--from='))?.slice(7)
if (from && process.argv.includes('--reset')) {
  console.error('Use either --reset or --from, not both.')
  process.exit(1)
}
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
await client.connect()
try {
  await client.query('begin')
  if (process.argv.includes('--reset')) {
    await client.query(`
      drop function if exists public.match_routes, public.explain_routes, public.ride_map, public.fmt_hm,
        public.fmt_dist, public.walk_m, public.match_settings, public.profiles_normalize, public.free_seats, public.test_addresses, public.publish_route, public.my_routes,
        public.set_route_active, public.cancel_ride_day, public.restore_ride_day, public.stop_candidates, public.stops_along,
        public.along, public.dist_m, public.my_profile_id, public.request_settings, public.ride_start, public.today_zg,
        public.request_deadline, public.live_status, public.expire_requests, public.settle_request, public.request_ride,
        public.my_requests, public.cancel_request, public.mark_seen, public.sim_driver_decide, public.route_requests,
        public.decide_request, public.sim_passenger_request, public.sim_expire, public.cancel_passengers, public.complete_run,
        public.close_old_runs, public.run_in_progress, public.my_route, public.my_run, public.today_rides, public.ride_view,
        public.start_ride, public.arrive_at_stop, public.depart_stop, public.finish_ride, public.sim_today_passenger, public.ride_settings,
        public.ride_phase, public.sim_ride_step cascade;
      drop table if exists public.ride_runs, public.ride_requests, public.route_cancellations, public.route_stops, public.routes, public.profiles, public.addresses cascade;`)
  }
  const dir = join(root, 'supabase', 'migrations')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql') && (!from || f >= from)).sort()) {
    console.log('migration', f)
    await client.query(readFileSync(join(dir, f), 'utf8'))
  }
  if (!from) {
    await client.query('set local search_path = public, extensions')
    console.log('seed.sql')
    await client.query(readFileSync(join(root, 'seed.sql'), 'utf8'))
  }
  await client.query('commit')
  console.log('Done.')
} catch (e) {
  await client.query('rollback')
  console.error(String(e))
  process.exitCode = 1
} finally {
  await client.end()
}
