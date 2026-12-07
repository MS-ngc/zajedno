import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_LOCAL_DB
  ? `${location.origin}/local-db`
  : (import.meta.env.VITE_SUPABASE_URL as string)
const key = import.meta.env.VITE_LOCAL_DB ? 'local' : (import.meta.env.VITE_SUPABASE_ANON_KEY as string)

export const supabase = createClient(url, key, { auth: { persistSession: false } })

export type Address = { key: string; name: string }

export type Query = { from: string; to: string; day: number; time: string; relaxed: boolean }

export type Ride = {
  route_id: string
  owner_name: string
  rating: number
  rides: number
  car: string
  price_cents: number
  seats: number
  board_stop: string
  alight_stop: string
  walk_board_m: number
  walk_alight_m: number
  board_min: number
  diff_min: number
}

export type Explained = Ride & { shown: boolean; reasons: string[] }

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

const args = (q: Query) => ({
  from_key: q.from,
  to_key: q.to,
  day: q.day,
  time_min: toMin(q.time),
  relaxed: q.relaxed,
})

export async function listAddresses(): Promise<Address[]> {
  const { data, error } = await supabase.from('addresses').select('key, name')
  if (error) throw error
  // Test data: start points (o*) before destinations (d*), as in the prototype.
  return (data as Address[]).sort(
    (a, b) => Number(a.key[0] !== 'o') - Number(b.key[0] !== 'o') || a.key.localeCompare(b.key, 'en', { numeric: true }),
  )
}

export async function matchRoutes(q: Query): Promise<Ride[]> {
  const { data, error } = await supabase.rpc('match_routes', args(q))
  if (error) throw error
  return data as Ride[]
}

export async function explainRoutes(q: Query): Promise<Explained[]> {
  const { data, error } = await supabase.rpc('explain_routes', args(q))
  if (error) throw error
  return data as Explained[]
}
