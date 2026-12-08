// Slice 4b: requests on the driver's own routes (SPEC-slice-4.md, "Provjera" 7 to 9).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, SEED_POINTS } from './db'
import { isoDate } from '../src/format'

const M = '00000000-0000-4000-a000-0000000000f1' // Marko, driver
const B = '00000000-0000-4000-a000-0000000000f2' // another real user, passenger

const day = (offset: number) => {
  const d = new Date()
  return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset))
}
const mondayOffset = (() => {
  const d = new Date()
  for (let i = 1; i <= 7; i++) if (new Date(d.getFullYear(), d.getMonth(), d.getDate() + i).getDay() === 1) return i
  throw new Error('no Monday')
})()
const MON = day(mondayOffset)

const o1 = { name: 'Ozaljska 20', ...SEED_POINTS.o1 }
const d1 = { name: 'Radnička cesta 80', ...SEED_POINTS.d1 }

let db: PGlite
let route: string
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${M}'), ('${B}');
    insert into profiles (auth_user_id, display_name, car, plate) values ('${M}', 'Marko S.', 'Škoda Fabia, bijela', 'ZG 1234-AB');
    insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.');`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})
// Each test starts with one route of Marko's (Mon to Fri, 7:30, 3 seats) and no requests.
beforeEach(async () => {
  await db.exec(`delete from ride_requests;
    delete from routes where owner_id = (select id from profiles where auth_user_id = '${M}')`)
  const rows = await as(db, M, `select publish_route($1::jsonb, '{0,1,2,3,4}', 450, null, 3, 250) as id`, [JSON.stringify([o1, d1])])
  route = rows[0].id
})

const simRequest = (user = M) => as(db, user, `select sim_passenger_request() as id`).then((r) => r[0].id as string)
const incoming = (user = M) => as(db, user, `select * from route_requests()`)
const decide = (user: string, id: string, accept: boolean) => as(db, user, `select decide_request($1, $2)`, [id, accept])
const status = async (id: string) => (await db.query<any>(`select status from ride_requests where id = $1`, [id])).rows[0].status
const seatsFor = (date: string) =>
  as(db, B, `select seats from explain_routes($1, $2, $3, $4, $5::date, 450) where route_id = $6`,
    [o1.lat, o1.lng, d1.lat, d1.lng, date, route]).then((r) => r[0].seats as number)

describe('test panel "Simuliraj putnika"', () => {
  it('needs an active route', async () => {
    await as(db, M, `select set_route_active($1, false)`, [route])
    await expect(simRequest()).rejects.toThrow('Prvo objavi rutu.')
  })

  it('a made-up passenger asks for the next ride, from the first stop to the last', async () => {
    const id = await simRequest()
    const [r] = await incoming()
    expect(r).toMatchObject({ id, route_id: route, status: 'pending', passenger_name: 'Ivana M.', rating: '4.8',
      board_stop: 'Ozaljska 20', alight_stop: 'Radnička cesta 80', board_min: 450, simulated: true })
    const { rows: [t] } = await db.query<any>(`select today_zg()::text as today, ride_date::text as d from ride_requests`)
    expect(t.d >= t.today).toBe(true)
    expect([1, 2, 3, 4, 5]).toContain(new Date(`${t.d}T12:00:00`).getDay())
  })

  it('each made-up passenger waits for one answer at a time', async () => {
    await simRequest()
    await simRequest()
    await simRequest()
    expect((await incoming()).map((r) => r.passenger_name).sort()).toEqual(['Ivana M.', 'Lana B.', 'Petar K.'])
    await expect(simRequest()).rejects.toThrow('Svi testni putnici već čekaju odgovor.')
  })

  it('lets the oldest waiting request expire', async () => {
    const first = await simRequest()
    await db.exec(`update ride_requests set created_at = now() - interval '1 minute'`)
    const second = await simRequest()
    await as(db, M, `select sim_expire()`)
    expect(await status(first)).toBe('expired')
    expect(await status(second)).toBe('pending')
    await as(db, M, `select sim_expire()`)
    await expect(as(db, M, `select sim_expire()`)).rejects.toThrow('Nema zahtjeva na čekanju.')
  })

  it('never lets a real passenger\'s request expire', async () => {
    await as(db, B, `select request_ride($1, $2::date, 0, 1)`, [route, MON])
    await expect(as(db, M, `select sim_expire()`)).rejects.toThrow('Nema zahtjeva na čekanju.')
  })
})

describe('the driver answers', () => {
  it('accepting takes a seat for that date, declining does not', async () => {
    const a = await as(db, B, `select request_ride($1, $2::date, 0, 1) as id`, [route, MON]).then((r) => r[0].id)
    expect(await seatsFor(MON)).toBe(3)
    await decide(M, a, true)
    expect(await status(a)).toBe('accepted')
    expect(await seatsFor(MON)).toBe(2)
    const b = await simRequest()
    await decide(M, b, false)
    expect(await status(b)).toBe('declined')
    expect((await incoming()).map((r) => r.status).sort()).toEqual(['accepted', 'declined'])
  })

  it('accepting is refused when the car is full', async () => {
    await db.exec(`update routes set seats = 1 where id = '${route}'`)
    const a = await as(db, B, `select request_ride($1, $2::date, 0, 1) as id`, [route, MON]).then((r) => r[0].id)
    const pid = (await db.query<any>(`select id from profiles where display_name = 'Ivana M.'`)).rows[0].id
    const { rows: [b] } = await db.query<any>(`insert into ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, expires_at)
      values ($1, $2, $3, 0, 1, 450, now() + interval '10 minutes') returning id`, [route, MON, pid])
    await decide(M, a, true)
    await expect(decide(M, b.id, true)).rejects.toThrow('Nema više slobodnih mjesta za taj dan.')
  })

  it('only the route\'s driver can answer, and only a waiting request', async () => {
    const id = await simRequest()
    await expect(decide(B, id, true)).rejects.toThrow('Zahtjev nije za tvoju rutu.')
    expect(await incoming(B)).toEqual([])
    await decide(M, id, false)
    await expect(decide(M, id, true)).rejects.toThrow('Zahtjev više ne čeka odgovor.')
  })
})

describe('the driver cancels', () => {
  it('cancelling a day cancels its waiting and confirmed passengers, who see it', async () => {
    const a = await as(db, B, `select request_ride($1, $2::date, 0, 1) as id`, [route, MON]).then((r) => r[0].id)
    await decide(M, a, true)
    await as(db, M, `select cancel_ride_day($1, $2::date)`, [route, MON])
    expect(await status(a)).toBe('driver_cancelled')
    const [mine] = await as(db, B, `select status, seen from my_requests()`)
    expect(mine).toEqual({ status: 'driver_cancelled', seen: false })
  })

  it('switching a route off cancels its future requests', async () => {
    const a = await as(db, B, `select request_ride($1, $2::date, 0, 1) as id`, [route, MON]).then((r) => r[0].id)
    const s = await simRequest()
    await decide(M, s, true)
    await as(db, M, `select set_route_active($1, false)`, [route])
    expect(await status(a)).toBe('driver_cancelled')
    expect(await status(s)).toBe('driver_cancelled')
  })
})

describe('access', () => {
  it('everything is refused when not signed in', async () => {
    for (const sql of [
      `select * from route_requests()`,
      `select decide_request(gen_random_uuid(), true)`,
      `select sim_passenger_request()`,
      `select sim_expire()`,
    ]) await expect(as(db, null, sql)).rejects.toThrow(/permission denied/)
  })
})
