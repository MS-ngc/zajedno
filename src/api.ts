import { createClient } from '@supabase/supabase-js'
import type { Place } from './places'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

// Session is kept in the browser so the user stays signed in after closing the app.
export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })

/** date is a local calendar date, 'YYYY-MM-DD'. */
export type Query = { from: Place; to: Place; date: string; time: string; relaxed: boolean }

export type Ride = {
  route_id: string
  owner_name: string
  rating: number | null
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
  board_seq: number
  alight_seq: number
}

export type Explained = Ride & { shown: boolean; reasons: string[] }

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

const args = (q: Query) => ({
  from_lat: q.from.lat,
  from_lng: q.from.lng,
  to_lat: q.to.lat,
  to_lng: q.to.lng,
  ride_date: q.date,
  time_min: toMin(q.time),
  relaxed: q.relaxed,
})

/** The seed test addresses (start points first). The made-up routes run near them. */
export async function testAddresses(): Promise<Place[]> {
  const { data, error } = await supabase.rpc('test_addresses')
  if (error) throw error
  return (data as { name: string; lat: number; lng: number }[]).map(({ name, lat, lng }) => ({ name, lat, lng }))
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

export type Profile = { id: string; display_name: string; car: string | null; plate: string | null }

export type SignInResult = 'ok' | 'wrong' | 'offline'

export async function signIn(email: string, password: string): Promise<SignInResult> {
  try {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (!error) return 'ok'
    return error.status === 400 ? 'wrong' : 'offline'
  } catch {
    return 'offline'
  }
}

export async function signOut() {
  await supabase.auth.signOut()
}

/** The signed-in user's profile, or null if they have not created one yet. */
export async function getMyProfile(): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('id, display_name, car, plate').maybeSingle()
  if (error) throw error
  return data as Profile | null
}

export async function saveProfile(userId: string, p: { display_name: string; car: string | null; plate: string | null }) {
  const { data: existing } = await supabase.from('profiles').select('id').maybeSingle()
  const { data, error } = existing
    ? await supabase.from('profiles').update(p).eq('id', existing.id).select('id, display_name, car, plate').single()
    : await supabase.from('profiles').insert({ ...p, auth_user_id: userId }).select('id, display_name, car, plate').single()
  if (error) throw error
  return data as Profile
}

export type Stop = { seq: number; name: string; lat: number; lng: number }

/** Stops of an active route, in order, for the schematic map. */
export async function routeStops(routeId: string): Promise<Stop[]> {
  const { data, error } = await supabase.rpc('ride_map', { route_id: routeId })
  if (error) throw error
  return data as Stop[]
}
