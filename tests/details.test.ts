// Slice 2b: data for the ride details screen (SPEC-slice-2b.md, "Provjera").
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb } from './db'

const U = '00000000-0000-4000-a000-0000000000c1'

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${U}')`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})

describe('search results carry the boarding and alighting stop numbers', () => {
  it('search A: Marija K. boards at stop 0 and alights at stop 2', async () => {
    const rows = await as(db, U, `select route_id, board_seq, alight_seq from match_routes('o1', 'd1', '2027-01-04', 450)`)
    expect(rows.find((r) => r.route_id === 'r1')).toEqual({ route_id: 'r1', board_seq: 0, alight_seq: 2 })
  })

  it('search D: Josip R. boards at the middle stop', async () => {
    const rows = await as(db, U, `select route_id, board_seq, alight_seq from match_routes('o4', 'd1', '2027-01-04', 420)`)
    expect(rows).toEqual([{ route_id: 'r7', board_seq: 1, alight_seq: 2 }])
  })

  it('explain_routes has the same columns', async () => {
    const rows = await as(db, U, `select board_seq, alight_seq from explain_routes('o1', 'd1', '2027-01-04', 450) where route_id = 'r1'`)
    expect(rows).toEqual([{ board_seq: 0, alight_seq: 2 }])
  })
})

describe('ride_map', () => {
  it('returns start, destination and all stops in order, with seed coordinates', async () => {
    const rows = await as(db, U, `select kind, seq, name, lat, lng from ride_map('r7', 'o4', 'd1')`)
    expect(rows).toEqual([
      { kind: 'from', seq: null, name: 'Dubrava, Avenija Dubrava 50', lat: 45.833, lng: 16.06 },
      { kind: 'to', seq: null, name: 'Radnička cesta 80', lat: 45.8, lng: 16.008 },
      { kind: 'stop', seq: 0, name: 'Sesvete – kolodvor', lat: 45.8305, lng: 16.1125 },
      { kind: 'stop', seq: 1, name: 'Dubrava – tržnica', lat: 45.8325, lng: 16.061 },
      { kind: 'stop', seq: 2, name: 'Radnička cesta 90', lat: 45.8005, lng: 16.009 },
    ])
  })

  it('is refused when not signed in', async () => {
    await expect(as(db, null, `select * from ride_map('r7', 'o4', 'd1')`)).rejects.toThrow(/permission denied/)
  })

  it('gives no stops for an inactive route', async () => {
    await db.query(`update routes set active = false where id = 'r7'`)
    try {
      const rows = await as(db, U, `select kind from ride_map('r7', 'o4', 'd1') where kind = 'stop'`)
      expect(rows).toEqual([])
    } finally {
      await db.query(`update routes set active = true where id = 'r7'`)
    }
  })

  it('never returns the plate', async () => {
    const rows = await as(db, U, `select * from ride_map('r7', 'o4', 'd1')`)
    expect(Object.keys(rows[0])).not.toContain('plate')
    expect(JSON.stringify(rows)).not.toContain('ZG 9045-MN')
  })
})
