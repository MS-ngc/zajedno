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
  /** My pending or accepted request for this ride, if any. */
  request_status: 'pending' | 'accepted' | null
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

// Driver side (slice 3c). Messages from the database are written for the user.

export type MyStop = { seq: number; name: string; offset_min: number; lat: number; lng: number }
export type MyRoute = {
  id: string
  car: string
  plate: string
  days: number[]
  dep_min: number
  seats: number
  price_cents: number
  active: boolean
  stops: MyStop[]
  cancelled: string[]
}

/** A refusal written for the user, or a generic message when the connection failed. */
export class UserError extends Error {}

function fail(error: { message: string; code?: string } | null): never {
  // P0001 = raise exception in our functions: the text is meant for the user.
  if (error?.code === 'P0001') throw new UserError(error.message)
  throw new UserError('Nema veze s poslužiteljem. Pokušaj ponovno.')
}

export async function myRoutes(): Promise<MyRoute[]> {
  const { data, error } = await supabase.rpc('my_routes')
  if (error) fail(error)
  return data as MyRoute[]
}

export type NewRoute = {
  points: Place[]
  days: number[]
  dep_min: number
  return_dep_min: number | null
  seats: number
  price_cents: number
}

export async function publishRoute(r: NewRoute): Promise<string[]> {
  const { data, error } = await supabase.rpc('publish_route', {
    points: r.points.map(({ name, lat, lng }) => ({ name, lat, lng })),
    days: r.days,
    dep_min: r.dep_min,
    return_dep_min: r.return_dep_min,
    seats: r.seats,
    price_cents: r.price_cents,
  })
  if (error) fail(error)
  return data as string[]
}

export async function setRouteActive(routeId: string, active: boolean) {
  const { error } = await supabase.rpc('set_route_active', { route_id: routeId, active })
  if (error) fail(error)
}

export async function cancelRideDay(routeId: string, date: string) {
  const { error } = await supabase.rpc('cancel_ride_day', { route_id: routeId, ride_date: date })
  if (error) fail(error)
}

export async function restoreRideDay(routeId: string, date: string) {
  const { error } = await supabase.rpc('restore_ride_day', { route_id: routeId, ride_date: date })
  if (error) fail(error)
}

export type Candidate = Place & { walk_m: number }

export async function stopCandidates(p: Place): Promise<Candidate[]> {
  const { data, error } = await supabase.rpc('stop_candidates', { lat: p.lat, lng: p.lng, max_m: 1000 })
  if (error) fail(error)
  return data as Candidate[]
}

export async function stopsAlong(b: Place, a: Place): Promise<Place[]> {
  const { data, error } = await supabase.rpc('stops_along', { b_lat: b.lat, b_lng: b.lng, a_lat: a.lat, a_lng: a.lng })
  if (error) fail(error)
  return data as Place[]
}

// Requests, passenger side (slice 4a).

export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled' | 'driver_cancelled' | 'completed'
/** Where a confirmed ride stands for the passenger (slice 5b). */
export type RidePhase = 'confirmed' | 'on_way' | 'near' | 'at_stop' | 'riding' | 'arrived' | 'no_show'
export type MyRequest = {
  id: string
  route_id: string
  ride_date: string
  status: RequestStatus
  seen: boolean
  expires_at: string
  board_stop: string
  alight_stop: string
  board_min: number
  owner_name: string
  rating: number | null
  rides: number
  car: string
  /** Only once the request is accepted. */
  plate: string | null
  price_cents: number
  /** The driver is made up, so the test panel may answer. */
  simulated: boolean
  /** Only for accepted and completed requests. */
  phase: RidePhase | null
  /** Estimated arrival at the boarding stop (on_way, near) or the alighting stop (riding). */
  eta: string | null
  /** After the ride: false when the driver marked a no-show. */
  rode: boolean | null
}

export async function requestRide(r: Ride, date: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_ride', {
    route_id: r.route_id, ride_date: date, board_seq: r.board_seq, alight_seq: r.alight_seq,
  })
  if (error) fail(error)
  return data as string
}

export async function myRequests(): Promise<MyRequest[]> {
  const { data, error } = await supabase.rpc('my_requests')
  if (error) fail(error)
  return data as MyRequest[]
}

export async function cancelRequest(id: string) {
  const { error } = await supabase.rpc('cancel_request', { request_id: id })
  if (error) fail(error)
}

export async function markSeen(id: string) {
  const { error } = await supabase.rpc('mark_seen', { request_id: id })
  if (error) fail(error)
}

/** Test panel "Simuliraj vozača": the made-up driver answers. Changes real data. */
export async function simDriverDecide(id: string, outcome: 'accept' | 'decline' | 'expire') {
  const { error } = await supabase.rpc('sim_driver_decide', { request_id: id, outcome })
  if (error) fail(error)
}

// Requests, driver side (slice 4b).

export type IncomingRequest = {
  id: string
  route_id: string
  ride_date: string
  status: RequestStatus
  passenger_name: string
  rating: number | null
  rides: number
  board_stop: string
  alight_stop: string
  board_min: number
  created_at: string
  expires_at: string
  /** The passenger is made up (test panel). */
  simulated: boolean
}

export async function routeRequests(): Promise<IncomingRequest[]> {
  const { data, error } = await supabase.rpc('route_requests')
  if (error) fail(error)
  return data as IncomingRequest[]
}

export async function decideRequest(id: string, accept: boolean) {
  const { error } = await supabase.rpc('decide_request', { request_id: id, accept })
  if (error) fail(error)
}

/** Test panel "Simuliraj putnika": a made-up passenger asks for my next ride. Changes real data. */
export async function simPassengerRequest() {
  const { error } = await supabase.rpc('sim_passenger_request')
  if (error) fail(error)
}

/** Test panel: the oldest waiting request from a made-up passenger expires. */
export async function simExpire() {
  const { error } = await supabase.rpc('sim_expire')
  if (error) fail(error)
}

// Today's ride, driver side (slice 5a).

export type TodayRide = {
  route_id: string
  ride_date: string
  dep_min: number
  first_stop: string
  last_stop: string
  passengers: number
  started: boolean
}

export type RideRun = {
  started_at: string
  at_seq: number | null
  at_time: string | null
  departed: boolean
  finished_at: string | null
}
export type RideStop = { seq: number; name: string; offset_min: number; lat: number; lng: number; boarding: number }
export type RidePassenger = {
  id: string
  name: string
  rating: number | null
  board_seq: number
  board_stop: string
  board_min: number
  alight_stop: string
  status: 'accepted' | 'completed' | 'cancelled'
  rode: boolean | null
}
export type RideView = {
  route_id: string
  ride_date: string
  dep_min: number
  price_cents: number
  run: RideRun | null
  stops: RideStop[]
  passengers: RidePassenger[]
}

export async function todayRides(): Promise<TodayRide[]> {
  const { data, error } = await supabase.rpc('today_rides')
  if (error) fail(error)
  return data as TodayRide[]
}

export async function rideView(routeId: string, date: string): Promise<RideView> {
  const { data, error } = await supabase.rpc('ride_view', { route_id: routeId, ride_date: date })
  if (error) fail(error)
  return data as RideView
}

export async function startRide(routeId: string, date: string) {
  const { error } = await supabase.rpc('start_ride', { route_id: routeId, ride_date: date })
  if (error) fail(error)
}

export async function arriveAtStop(routeId: string, date: string, seq: number) {
  const { error } = await supabase.rpc('arrive_at_stop', { route_id: routeId, ride_date: date, seq })
  if (error) fail(error)
}

export async function departStop(routeId: string, date: string) {
  const { error } = await supabase.rpc('depart_stop', { route_id: routeId, ride_date: date })
  if (error) fail(error)
}

export async function finishRide(routeId: string, date: string, noShow: string[]) {
  const { error } = await supabase.rpc('finish_ride', { route_id: routeId, ride_date: date, no_show: noShow })
  if (error) fail(error)
}

/** Test panel: a made-up passenger with a confirmed seat on today's ride. Changes real data. */
export async function simTodayPassenger() {
  const { error } = await supabase.rpc('sim_today_passenger')
  if (error) fail(error)
}

/** Test panel "Simuliraj vožnju": the made-up driver drives my confirmed ride. Changes real data. */
export async function simRideStep(id: string, step: 'start' | 'next' | 'finish') {
  const { error } = await supabase.rpc('sim_ride_step', { request_id: id, step })
  if (error) fail(error)
}
