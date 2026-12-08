import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { freshDb, P, SEED_POINTS } from './db'

type Expected = {
  id: string
  from: string
  to: string
  day: number
  time: string
  relaxed: boolean
  results: {
    route: string
    owner: string
    board: string
    alight: string
    walk_board_m: number
    walk_alight_m: number
    board_time: number
    diff_min: number
    price_eur: number
  }[]
}

const searches: Expected[] = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'expected.json'), 'utf8'),
)
// expected.json gives a weekday (0 = Monday); searches run in the week of Monday 4 January 2027.
const dateOf = (day: number) => `2027-01-${String(4 + day).padStart(2, '0')}`
const pts = (key: string) => [SEED_POINTS[key].lat, SEED_POINTS[key].lng]
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
}, 60_000)
afterAll(async () => {
  await db?.close()
})

async function match(q: { from: string; to: string; day: number; time: string; relaxed: boolean }) {
  const { rows } = await db.query<any>(
    `select * from match_routes($1, $2, $3, $4, $5, $6, $7)`,
    [...pts(q.from), ...pts(q.to), dateOf(q.day), toMin(q.time), q.relaxed],
  )
  return rows
}

async function explain(q: { from: string; to: string; day: number; time: string; relaxed?: boolean }) {
  const { rows } = await db.query<any>(
    `select route_id, owner_name, shown, reasons from explain_routes($1, $2, $3, $4, $5, $6, $7)`,
    [...pts(q.from), ...pts(q.to), dateOf(q.day), toMin(q.time), q.relaxed ?? false],
  )
  return Object.fromEntries(rows.map((r) => [r.route_id, r]))
}

describe('match_routes returns the results from expected.json, in order', () => {
  for (const s of searches) {
    it(`search ${s.id}: ${s.from} -> ${s.to}, day ${s.day} ${s.time}${s.relaxed ? ' (relaxed)' : ''}`, async () => {
      const rows = await match(s)
      expect(
        rows.map((r) => ({
          route: r.route_id,
          owner: r.owner_name,
          board: r.board_stop,
          alight: r.alight_stop,
          walk_board_m: r.walk_board_m,
          walk_alight_m: r.walk_alight_m,
          board_time: r.board_min,
          diff_min: r.diff_min,
          price_eur: r.price_cents / 100,
        })),
      ).toEqual(s.results)
    })
  }
})

describe('explain_routes says why a ride is or is not shown', () => {
  const A = { from: 'o1', to: 'd1', day: 0, time: '07:30' }

  it('shown rides have no reasons and match match_routes', async () => {
    const ex = await explain(A)
    const shown = Object.values(ex).filter((r: any) => r.shown).map((r: any) => r.route_id).sort()
    expect(shown).toEqual(['r1', 'r13', 'r2'])
    for (const id of shown) expect(ex[id].reasons).toEqual([])
  })

  it('every route gets a row, hidden rides have at least one reason', async () => {
    const ex = await explain(A)
    expect(Object.keys(ex)).toHaveLength(14)
    for (const r of Object.values(ex) as any[]) if (!r.shown) expect(r.reasons.length).toBeGreaterThan(0)
  })

  it('return route drives the opposite way (Marta V.)', async () => {
    expect((await explain(A)).r11.reasons).toContain('Vozi u suprotnom smjeru')
  })

  it('boarding stop too far (Tomislav H., 620 m)', async () => {
    expect((await explain(A)).r4.reasons).toContain('Ukrcaj je 620 m od tebe (najviše 500 m)')
  })

  it('relaxed search accepts the same boarding stop', async () => {
    expect((await explain({ ...A, relaxed: true })).r4.shown).toBe(true)
  })

  it('alighting stop too far is reported with km formatting', async () => {
    // Ana B. ends at Vukovarova, far from Radnička cesta 80.
    const r5 = (await explain(A)).r5
    expect(r5.shown).toBe(false)
    expect(r5.reasons.some((x: string) => /^Iskrcaj je \d,\d km od cilja \(najviše 500 m\)$/.test(x))).toBe(true)
  })

  it('departure too far from the wanted time (Petra L., 8:20)', async () => {
    expect((await explain(A)).r3.reasons).toContain('Polazak 8:20 je 50 min od tvog vremena (najviše 15)')
  })

  it('full route is not shown (Mario V.)', async () => {
    const r10 = (await explain({ from: 'o2', to: 'd1', day: 0, time: '07:45' })).r10
    expect(r10.shown).toBe(false)
    expect(r10.reasons).toContain('Nema slobodnih mjesta')
  })

  it('no rides on Saturday', async () => {
    const ex = await explain({ ...A, day: 5 })
    for (const r of Object.values(ex) as any[]) expect(r.reasons).toContain('Ne vozi taj dan')
  })

  it('inactive route is not shown', async () => {
    await db.query(`update routes set active = false where id = 'r13'`)
    try {
      const r13 = (await explain(A)).r13
      expect(r13.shown).toBe(false)
      expect(r13.reasons).toContain('Ruta nije aktivna')
    } finally {
      await db.query(`update routes set active = true where id = 'r13'`)
    }
  })

  it('declined ride is not shown for that passenger', async () => {
    const { rows } = await db.query<any>(
      `select reasons from explain_routes(${P.o1}, ${P.d1}, '2027-01-04', 450, false, array['r13'])`,
    )
    expect(rows.flatMap((r) => r.reasons)).toContain('Vozač je odbio tvoj zahtjev')
  })
})

describe('match_settings keeps the limits in one place', () => {
  it('default and relaxed limits', async () => {
    const { rows } = await db.query<any>(
      `select (match_settings(false)).*, (match_settings(true)).max_walk_m as rw, (match_settings(true)).max_diff_min as rt`,
    )
    expect(rows[0]).toMatchObject({ max_walk_m: 500, max_diff_min: 15, rw: 1000, rt: 30 })
  })
})

describe('ride on a date', () => {
  const A = { from: 'o1', to: 'd1', day: 0, time: '07:30' }

  it('the weekday comes from the date (Saturday 9 January 2027 has no rides)', async () => {
    const { rows } = await db.query<any>(`select * from match_routes(${P.o1}, ${P.d1}, '2027-01-09', 450)`)
    expect(rows).toEqual([])
  })

  it('a cancelled date hides the ride with a reason, other dates are not affected', async () => {
    await db.query(`insert into route_cancellations (route_id, ride_date) values ('r1', '2027-01-04')`)
    try {
      const r1 = (await explain(A)).r1
      expect(r1.shown).toBe(false)
      expect(r1.reasons).toEqual(['Vozač je otkazao taj dan'])
      expect((await match({ ...A, relaxed: false })).map((r) => r.route_id)).toEqual(['r13', 'r2'])
      expect((await explain({ ...A, day: 1 })).r1.shown).toBe(true)
    } finally {
      await db.query(`delete from route_cancellations where route_id = 'r1'`)
    }
    // Restored: shown again.
    expect((await explain(A)).r1.shown).toBe(true)
  })

  it('a cancelled date of the same route a week later does not count', async () => {
    await db.query(`insert into route_cancellations (route_id, ride_date) values ('r1', '2027-01-11')`)
    try {
      expect((await explain(A)).r1.shown).toBe(true)
    } finally {
      await db.query(`delete from route_cancellations where route_id = 'r1'`)
    }
  })

  it('seats are the free seats for that date', async () => {
    const { rows } = await db.query<any>(`select route_id, seats from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450) where route_id = 'r1'`)
    const { rows: car } = await db.query<any>(`select seats from routes where id = 'r1'`)
    expect(rows[0].seats).toBe(car[0].seats)
  })
})

describe('search with any coordinates (slice 3b)', () => {
  it('a real address (Radnička cesta 80 from OpenStreetMap) finds the same drivers as test address d1', async () => {
    const { rows } = await db.query<any>(
      `select owner_name, walk_alight_m from match_routes(${P.o1}, 45.8008326, 16.0071297, '2027-01-04', 450)`,
    )
    expect(rows.map((r) => r.owner_name)).toEqual(['Filip T.', 'Marija K.', 'Ivan P.'])
  })

  it('an address with no route nearby finds nothing', async () => {
    const { rows } = await db.query<any>(`select * from match_routes(45.33, 14.44, ${P.d1}, '2027-01-04', 450)`)
    expect(rows).toEqual([])
  })
})
