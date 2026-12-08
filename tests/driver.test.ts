// Slice 3c: publishing and managing own routes (SPEC-slice-3.md, "Provjera" 3 to 7).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, P, SEED_POINTS } from './db'

const M = '00000000-0000-4000-a000-0000000000d1' // Marko, has a car
const B = '00000000-0000-4000-a000-0000000000d2' // another passenger
const N = '00000000-0000-4000-a000-0000000000d3' // no car

const o1 = { name: 'Ozaljska 20', ...SEED_POINTS.o1 }
const o3 = { name: 'Jarunska 10', ...SEED_POINTS.o3 }
const d1 = { name: 'Radnička cesta 80', ...SEED_POINTS.d1 }

type Pub = { points?: object[]; days?: number[]; dep?: number; ret?: number | null; seats?: number; price?: number }
const publish = (user: string, p: Pub = {}) =>
  as(db, user, `select publish_route($1::jsonb, $2::int[], $3, $4, $5, $6) as id`, [
    JSON.stringify(p.points ?? [o1, d1]), p.days ?? [0, 1, 2, 3, 4], p.dep ?? 450, p.ret ?? null, p.seats ?? 3, p.price ?? 250,
  ]).then((rows) => rows.map((r) => r.id as string))

function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (x: number) => (x * Math.PI) / 180
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${M}'), ('${B}'), ('${N}');
    insert into profiles (auth_user_id, display_name, car, plate) values ('${M}', 'Marko S.', 'Škoda Fabia, bijela', 'ZG 1234-AB');
    insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.'), ('${N}', 'Nina N.');`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})

// Each test starts without Marko's routes.
const clear = () => db.exec(`delete from routes where owner_id = (select id from profiles where auth_user_id = '${M}')`)

describe('publish_route', () => {
  it('creates a route with the car and plate from the profile, stops in order and estimated times', async () => {
    await clear()
    const [id] = await publish(M, { points: [o3, d1] })
    const { rows: [r] } = await db.query<any>(`select car, plate, days, dep_min, seats, price_cents, active from routes where id = $1`, [id])
    expect(r).toEqual({ car: 'Škoda Fabia, bijela', plate: 'ZG 1234-AB', days: [0, 1, 2, 3, 4], dep_min: 450, seats: 3, price_cents: 250, active: true })
    const { rows: stops } = await db.query<any>(`select seq, name, offset_min from route_stops where route_id = $1 order by seq`, [id])
    const total = Math.max(8, Math.round((distM(o3, d1) * 1.3) / 500))
    expect(stops).toEqual([
      { seq: 0, name: 'Jarunska 10', offset_min: 0 },
      { seq: 1, name: 'Radnička cesta 80', offset_min: total },
    ])
  })

  it('puts stops along the way in driving order, whatever order they come in', async () => {
    await clear()
    const along = await as(db, M, `select name, lat, lng from stops_along($1, $2, $3, $4)`, [o3.lat, o3.lng, d1.lat, d1.lng])
    expect(along.length).toBeGreaterThanOrEqual(2)
    const [id] = await publish(M, { points: [o3, along[1], along[0], d1] })
    const { rows } = await db.query<any>(`select name, offset_min from route_stops where route_id = $1 order by seq`, [id])
    expect(rows.map((r) => r.name)).toEqual([o3.name, along[0].name, along[1].name, d1.name])
    const offs = rows.map((r) => r.offset_min)
    expect([...offs].sort((a, b) => a - b)).toEqual(offs)
  })

  it('with a return time also creates the way back, stops reversed', async () => {
    await clear()
    const ids = await publish(M, { points: [o3, d1], ret: 990 })
    expect(ids).toHaveLength(2)
    const { rows } = await db.query<any>(
      `select r.dep_min, array_agg(s.name order by s.seq) as names from routes r join route_stops s on s.route_id = r.id
       where r.id = $1 group by r.dep_min`, [ids[1]])
    expect(rows).toEqual([{ dep_min: 990, names: ['Radnička cesta 80', 'Jarunska 10'] }])
  })

  it.each([
    ['price 0,50 €', { price: 50 }, /Cijena mora biti/],
    ['price 4,50 €', { price: 450 }, /Cijena mora biti/],
    ['price 2,30 €', { price: 230 }, /Cijena mora biti/],
    ['0 seats', { seats: 0 }, /od 1 do 4/],
    ['5 seats', { seats: 5 }, /od 1 do 4/],
    ['no days', { days: [] }, /barem jedan dan/],
    ['one point', { points: [o3] }, /od 2 do 6 točaka/],
    ['boarding and alighting closer than 1 km', { points: [o1, { name: 'Blizu', lat: o1.lat + 0.005, lng: o1.lng }] }, /barem 1 km/],
    ['a point outside the box around Croatia (Belgrade)', { points: [o3, { name: 'Beograd', lat: 44.8, lng: 20.46 }] }, /u Hrvatskoj/],
    ['a point without a name', { points: [o3, { ...d1, name: '  ' }] }, /ime/],
  ])('refuses %s', async (_label, p, msg) => {
    await expect(publish(M, p)).rejects.toThrow(msg)
  })

  it('refuses a profile without a car', async () => {
    await expect(publish(N)).rejects.toThrow('Za objavu rute dodaj auto u profilu.')
  })

  it('refuses the 11th active route', async () => {
    await clear()
    for (let i = 0; i < 5; i++) await publish(M, { ret: 990 })
    await expect(publish(M)).rejects.toThrow(/najviše 10 aktivnih/)
    const [mine] = await as(db, M, `select id from my_routes() limit 1`)
    await as(db, M, `select set_route_active($1, false)`, [mine.id])
    expect(await publish(M)).toHaveLength(1)
    await expect(as(db, M, `select set_route_active($1, true)`, [mine.id])).rejects.toThrow(/najviše 10 aktivnih/)
  })

  it('is refused when not signed in', async () => {
    await expect(publish(null as unknown as string)).rejects.toThrow(/permission denied/)
  })
})

describe('own routes', () => {
  it('my_routes gives only my routes, with stops and cancelled dates', async () => {
    await clear()
    const [id] = await publish(M, { points: [o3, d1], days: [0, 1, 2, 3, 4, 5, 6] })
    const mine = await as(db, M, `select id, plate, days, stops, cancelled from my_routes()`)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ id, plate: 'ZG 1234-AB', days: [0, 1, 2, 3, 4, 5, 6], cancelled: [] })
    expect(mine[0].stops.map((s: any) => s.name)).toEqual(['Jarunska 10', 'Radnička cesta 80'])
    expect(await as(db, B, `select * from my_routes()`)).toEqual([])
  })

  it('cancels and restores a date; only days the route drives, in the next two weeks', async () => {
    await clear()
    const [id] = await publish(M, { days: [0, 1, 2, 3, 4, 5, 6] })
    await as(db, M, `select cancel_ride_day($1, current_date + 1)`, [id])
    const [{ cancelled }] = await as(db, M, `select cancelled from my_routes()`)
    const { rows: [{ d }] } = await db.query<any>(`select (current_date + 1)::text as d`)
    expect(cancelled.map((x: Date | string) => (typeof x === 'string' ? x : x.toISOString().slice(0, 10)))).toEqual([d])
    await as(db, M, `select restore_ride_day($1, current_date + 1)`, [id])
    expect((await as(db, M, `select cancelled from my_routes()`))[0].cancelled).toEqual([])
    await expect(as(db, M, `select cancel_ride_day($1, current_date + 20)`, [id])).rejects.toThrow(/dva tjedna/)
    await expect(as(db, M, `select cancel_ride_day($1, current_date - 1)`, [id])).rejects.toThrow(/dva tjedna/)

    await clear()
    const [weekdays] = await publish(M, { days: [0] })
    await expect(
      as(db, M, `select cancel_ride_day($1, current_date + ((8 - extract(isodow from current_date)::int) % 7) + 1)`, [weekdays]),
    ).rejects.toThrow(/ionako ne vozi/)
  })

  it("cannot switch off another driver's route or cancel its day", async () => {
    await expect(as(db, M, `select set_route_active('r1', false)`)).rejects.toThrow('Ruta nije tvoja.')
    await expect(as(db, M, `select cancel_ride_day('r1', current_date + 1)`)).rejects.toThrow('Ruta nije tvoja.')
    await expect(as(db, M, `select restore_ride_day('r1', current_date + 1)`)).rejects.toThrow('Ruta nije tvoja.')
    const { rows } = await db.query<any>(`select active from routes where id = 'r1'`)
    expect(rows[0].active).toBe(true)
  })

  it('not signed in: none of the driver functions', async () => {
    for (const sql of [
      `select * from my_routes()`,
      `select set_route_active('r1', false)`,
      `select cancel_ride_day('r1', current_date + 1)`,
      `select restore_ride_day('r1', current_date + 1)`,
      `select * from stop_candidates(45.8, 16.0)`,
      `select * from stops_along(45.78, 15.91, 45.8, 16.0)`,
    ]) await expect(as(db, null, sql)).rejects.toThrow(/permission denied/)
  })
})

describe('own route in the search', () => {
  it('is hidden from me with a reason, found by another user, and not found when switched off', async () => {
    await clear()
    const [id] = await publish(M, { points: [o1, d1], dep: 450 })
    const q = `select route_id, shown, reasons from explain_routes(${P.o1}, ${P.d1}, '2027-01-04', 450) where route_id = '${id}'`
    expect(await as(db, M, q)).toEqual([{ route_id: id, shown: false, reasons: ['Tvoja vlastita ruta'] }])
    const forB = await as(db, B, `select route_id, owner_name, walk_board_m from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
    expect(forB.find((r) => r.route_id === id)).toEqual({ route_id: id, owner_name: 'Marko S.', walk_board_m: 0 })
    await as(db, M, `select set_route_active($1, false)`, [id])
    expect((await as(db, B, `select route_id from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)).map((r) => r.route_id)).not.toContain(id)
  })
})

describe('stop_candidates', () => {
  it('gives up to 3 existing stops within the distance, nearest first, without driver or plate', async () => {
    const rows = await as(db, M, `select * from stop_candidates($1, $2, 1000)`, [SEED_POINTS.o1.lat, SEED_POINTS.o1.lng])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(3)
    expect(Object.keys(rows[0]).sort()).toEqual(['lat', 'lng', 'name', 'walk_m'])
    const w = rows.map((r) => r.walk_m)
    expect([...w].sort((a, b) => a - b)).toEqual(w)
    expect(w.every((x) => x <= 1000)).toBe(true)
    expect(rows.map((r) => r.name)).toContain('Ozaljska 38')
  })

  it('finds nothing far from any route', async () => {
    expect(await as(db, M, `select * from stop_candidates(45.33, 14.44, 1000)`)).toEqual([])
  })
})
