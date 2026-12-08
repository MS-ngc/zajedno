// Slice 5a: today's ride, driver side (SPEC-slice-5.md, "Provjera" 1, 2, 4, 5, 6 and 7).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, SEED_POINTS } from './db'

const M = '00000000-0000-4000-a000-0000000000c1' // Marko, driver
const B = '00000000-0000-4000-a000-0000000000c2' // another real user
const IVANA = '00000000-0000-4000-8000-000000000101'
const PETAR = '00000000-0000-4000-8000-000000000102'
const LANA = '00000000-0000-4000-8000-000000000103'

const o1 = { name: 'Ozaljska 20', ...SEED_POINTS.o1 }
const d1 = { name: 'Radnička cesta 80', ...SEED_POINTS.d1 }

let db: PGlite
let route: string
let today: string

beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${M}'), ('${B}');
    insert into profiles (auth_user_id, display_name, car, plate) values ('${M}', 'Marko S.', 'Škoda Fabia, bijela', 'ZG 1234-AB');
    insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.');`)
  today = (await db.query<any>(`select today_zg()::text as d`)).rows[0].d
}, 60_000)
afterAll(async () => {
  await db?.close()
})

// Each test: Marko's route every day at 7:30, with one stop along the way, and no requests.
beforeEach(async () => {
  await db.exec(`delete from ride_requests; delete from ride_runs; delete from route_cancellations;
    delete from routes where owner_id = (select id from profiles where auth_user_id = '${M}');
    update profiles set rides = 0 where id in ('${IVANA}', '${PETAR}', '${LANA}') or auth_user_id = '${M}';`)
  const along = await as(db, M, `select name, lat, lng from stops_along($1, $2, $3, $4)`, [o1.lat, o1.lng, d1.lat, d1.lng])
  const rows = await as(db, M, `select publish_route($1::jsonb, '{0,1,2,3,4,5,6}', 450, null, 3, 250) as id`,
    [JSON.stringify([o1, along[0], d1])])
  route = rows[0].id
})

// An accepted passenger today, boarding at seq b.
const accepted = async (passenger: string, b = 0, a = 2, date = today) =>
  (await db.query<any>(`insert into ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, status, expires_at)
    values ($1, $2, $3, $4, $5, 450, 'accepted', now()) returning id`, [route, date, passenger, b, a])).rows[0].id as string
const call = (fn: string, ...args: unknown[]) =>
  as(db, M, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args)
const finish = (noShow: string[]) => as(db, M, `select finish_ride($1, $2::date, $3::uuid[])`, [route, today, noShow])
const view = () => as(db, M, `select ride_view($1, $2::date) as v`, [route, today]).then((r) => r[0].v)
const rides = async (id: string) => (await db.query<any>(`select rides from profiles where id = $1`, [id])).rows[0].rides

describe('Današnja vožnja', () => {
  it('lists today\'s rides that have confirmed passengers', async () => {
    expect(await as(db, M, `select * from today_rides()`)).toEqual([])
    await accepted(IVANA)
    await accepted(PETAR, 1)
    const [r] = await as(db, M, `select route_id, ride_date::text as d, dep_min, first_stop, last_stop, passengers, started from today_rides()`)
    expect(r).toEqual({ route_id: route, d: today, dep_min: 450, first_stop: 'Ozaljska 20', last_stop: 'Radnička cesta 80', passengers: 2, started: false })
    expect(await as(db, B, `select * from today_rides()`)).toEqual([])
  })

  it('shows stops, passengers in boarding order, and who boards where', async () => {
    await accepted(PETAR, 1)
    await accepted(IVANA, 0)
    const v = await view()
    expect(v.run).toBeNull()
    expect(v.passengers.map((p: any) => [p.name, p.board_seq, p.status])).toEqual([['Ivana M.', 0, 'accepted'], ['Petar K.', 1, 'accepted']])
    expect(v.stops.map((s: any) => s.boarding)).toEqual([1, 1, 0])
    await expect(as(db, B, `select ride_view($1, $2::date)`, [route, today])).rejects.toThrow('Ruta nije tvoja.')
  })
})

describe('Kreni', () => {
  it('starts today\'s ride once', async () => {
    await accepted(IVANA)
    await call('start_ride', route, today)
    expect((await view()).run).toMatchObject({ at_seq: null, departed: false, finished_at: null })
    await expect(call('start_ride', route, today)).rejects.toThrow('Vožnja je već krenula.')
  })

  it('is refused without passengers, on another day, on a cancelled day and for another driver', async () => {
    await expect(call('start_ride', route, today)).rejects.toThrow('Nema potvrđenih putnika.')
    await accepted(IVANA)
    const tomorrow = (await db.query<any>(`select (today_zg() + 1)::text as d`)).rows[0].d
    await expect(call('start_ride', route, tomorrow)).rejects.toThrow('Vožnju možeš pokrenuti samo na dan vožnje.')
    await expect(as(db, B, `select start_ride($1, $2::date)`, [route, today])).rejects.toThrow('Ruta nije tvoja.')
    await db.exec(`insert into route_cancellations (route_id, ride_date) values ('${route}', '${today}')`)
    await expect(call('start_ride', route, today)).rejects.toThrow('Taj dan je otkazan.')
  })
})

describe('stops along the ride', () => {
  it('arrives only at stops with passengers, in order, and departs from the stop it is at', async () => {
    await accepted(IVANA, 0)
    await accepted(PETAR, 1)
    await expect(call('arrive_at_stop', route, today, 0)).rejects.toThrow('Vožnja nije u tijeku.')
    await call('start_ride', route, today)
    await expect(call('depart_stop', route, today)).rejects.toThrow('Nisi na točki.')
    await expect(call('arrive_at_stop', route, today, 2)).rejects.toThrow('Na toj točki nitko ne ulazi.')
    await call('arrive_at_stop', route, today, 0)
    expect((await view()).run).toMatchObject({ at_seq: 0, departed: false })
    await expect(call('arrive_at_stop', route, today, 1)).rejects.toThrow('Prvo javi da krećeš dalje.')
    await call('depart_stop', route, today)
    expect((await view()).run).toMatchObject({ at_seq: 0, departed: true })
    await expect(call('arrive_at_stop', route, today, 0)).rejects.toThrow('Ta točka je već prošla.')
    await call('arrive_at_stop', route, today, 1)
    expect((await view()).run.at_seq).toBe(1)
  })

  it('may skip a stop', async () => {
    await accepted(IVANA, 0)
    await accepted(PETAR, 1)
    await call('start_ride', route, today)
    await call('arrive_at_stop', route, today, 1)
    expect((await view()).run.at_seq).toBe(1)
  })
})

describe('Završi vožnju', () => {
  it('marks everyone as having ridden except the no-shows, and counts the rides', async () => {
    const i = await accepted(IVANA, 0)
    const p = await accepted(PETAR, 1)
    const l = await accepted(LANA, 0)
    await call('start_ride', route, today)
    await finish([p])
    const { rows } = await db.query<any>(`select id, status, rode from ride_requests order by id`)
    expect(Object.fromEntries(rows.map((r) => [r.id, [r.status, r.rode]]))).toEqual({
      [i]: ['completed', true], [p]: ['completed', false], [l]: ['completed', true],
    })
    expect([await rides(IVANA), await rides(PETAR), await rides(LANA)]).toEqual([1, 0, 1])
    const me = (await db.query<any>(`select rides from profiles where auth_user_id = '${M}'`)).rows[0].rides
    expect(me).toBe(1)
    expect((await view()).run.finished_at).not.toBeNull()
    expect(await as(db, M, `select * from today_rides()`)).toEqual([])
    await expect(finish([])).rejects.toThrow('Vožnja nije u tijeku.')
  })

  it('needs a started ride, and no-shows must be passengers of this ride', async () => {
    await accepted(IVANA)
    await expect(finish([])).rejects.toThrow('Vožnja nije u tijeku.')
    await call('start_ride', route, today)
    const other = (await db.query<any>(`select gen_random_uuid() as id`)).rows[0].id
    await expect(finish([other])).rejects.toThrow('Putnik nije u ovoj vožnji.')
  })

  it('a ride left unfinished is closed after midnight with everyone as having ridden', async () => {
    const yesterday = (await db.query<any>(`select (today_zg() - 1)::text as d`)).rows[0].d
    const i = await accepted(IVANA, 0, 2, yesterday)
    await db.exec(`insert into ride_runs (route_id, ride_date, started_at) values ('${route}', '${yesterday}', now() - interval '1 day')`)
    await as(db, M, `select * from today_rides()`)
    expect((await db.query<any>(`select status, rode from ride_requests where id = $1`, [i])).rows[0]).toEqual({ status: 'completed', rode: true })
    expect(await rides(IVANA)).toBe(1)
    const run = (await db.query<any>(`select finished_at from ride_runs where ride_date = $1`, [yesterday])).rows[0]
    expect(run.finished_at).not.toBeNull()
  })
})

describe('cancelling during a ride', () => {
  it('the driver cannot cancel the day or switch the route off while the ride is on', async () => {
    await accepted(IVANA)
    await call('start_ride', route, today)
    await expect(call('cancel_ride_day', route, today)).rejects.toThrow('Vožnja je u tijeku. Završi je prije otkazivanja.')
    await expect(as(db, M, `select set_route_active($1, false)`, [route])).rejects.toThrow('Vožnja je u tijeku. Završi je prije otkazivanja.')
    await finish([])
    await as(db, M, `select set_route_active($1, false)`, [route])
  })

  it('a passenger who cancelled stays on the list, marked', async () => {
    const i = await accepted(IVANA)
    await accepted(PETAR, 1)
    await db.exec(`update ride_requests set status = 'cancelled' where id = '${i}'`)
    const v = await view()
    expect(v.passengers.map((p: any) => [p.name, p.status])).toEqual([['Ivana M.', 'cancelled'], ['Petar K.', 'accepted']])
    expect(v.stops.map((s: any) => s.boarding)).toEqual([0, 1, 0])
  })
})

describe('access', () => {
  it('everything is refused when not signed in', async () => {
    for (const sql of [
      `select * from today_rides()`,
      `select ride_view('r1', current_date)`,
      `select start_ride('r1', current_date)`,
      `select arrive_at_stop('r1', current_date, 0)`,
      `select depart_stop('r1', current_date)`,
      `select finish_ride('r1', current_date, '{}')`,
    ]) await expect(as(db, null, sql)).rejects.toThrow(/permission denied/)
    await expect(as(db, M, `select * from ride_runs`)).rejects.toThrow(/permission denied/)
  })
})

describe('test panel "Putnik za danas"', () => {
  it('gives today\'s ride a confirmed made-up passenger, whatever the time', async () => {
    const id = (await as(db, M, `select sim_today_passenger() as id`))[0].id
    const { rows: [q] } = await db.query<any>(`select route_id, ride_date::text as d, status, board_seq, alight_seq from ride_requests where id = $1`, [id])
    expect(q).toEqual({ route_id: route, d: today, status: 'accepted', board_seq: 0, alight_seq: 2 })
    // The next one boards at the next stop without passengers.
    const id2 = (await as(db, M, `select sim_today_passenger() as id`))[0].id
    expect((await db.query<any>(`select board_seq from ride_requests where id = $1`, [id2])).rows[0].board_seq).toBe(1)
    await as(db, M, `select sim_today_passenger()`)
    await expect(as(db, M, `select sim_today_passenger()`)).rejects.toThrow('Nema današnje vožnje za koju bi testni putnik mogao dobiti mjesto.')
    await expect(as(db, null, `select sim_today_passenger()`)).rejects.toThrow(/permission denied/)
  })
})
