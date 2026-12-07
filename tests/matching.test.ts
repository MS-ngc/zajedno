import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { freshDb } from './db'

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
    `select * from match_routes($1, $2, $3, $4, $5)`,
    [q.from, q.to, q.day, toMin(q.time), q.relaxed],
  )
  return rows
}

async function explain(q: { from: string; to: string; day: number; time: string; relaxed?: boolean }) {
  const { rows } = await db.query<any>(
    `select route_id, owner_name, shown, reasons from explain_routes($1, $2, $3, $4, $5)`,
    [q.from, q.to, q.day, toMin(q.time), q.relaxed ?? false],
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
      `select reasons from explain_routes('o1', 'd1', 0, 450, false, array['r13'])`,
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

describe('access for the public API key (anon role)', () => {
  async function asAnon<T>(sql: string): Promise<T[]> {
    await db.exec('set role anon')
    try {
      return (await db.query<T>(sql)).rows
    } finally {
      await db.exec('reset role')
    }
  }

  it('can read addresses for the search screen', async () => {
    expect(await asAnon('select key, name from public.addresses')).toHaveLength(10)
  })

  it('can call match_routes and explain_routes', async () => {
    expect(await asAnon(`select * from public.match_routes('o1', 'd1', 0, 450)`)).toHaveLength(3)
    expect(await asAnon(`select * from public.explain_routes('o1', 'd1', 0, 450)`)).toHaveLength(14)
  })

  it('cannot read routes or stops directly (plates stay private)', async () => {
    await expect(asAnon('select plate from public.routes')).rejects.toThrow(/permission denied/)
    await expect(asAnon('select * from public.route_stops')).rejects.toThrow(/permission denied/)
  })

  it('cannot change or empty the tables', async () => {
    await expect(asAnon(`delete from public.addresses`)).rejects.toThrow(/permission denied/)
    await expect(asAnon('truncate public.addresses')).rejects.toThrow(/permission denied/)
  })
})
