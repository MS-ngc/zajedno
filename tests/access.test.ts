// Slice 2: sign-in, profiles and access per user (SPEC-slice-2.md, "Provjera").
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, P } from './db'

const A = '00000000-0000-4000-a000-00000000000a'
const B = '00000000-0000-4000-a000-00000000000b'

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${A}'), ('${B}')`)
  // B already has a profile; A creates one in the tests.
  await db.exec(`insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.')`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})

describe('not signed in (anon)', () => {
  it('cannot read addresses', async () => {
    await expect(as(db, null, 'select * from addresses')).rejects.toThrow(/permission denied/)
  })
  it('cannot search', async () => {
    await expect(as(db, null, `select * from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)).rejects.toThrow(/permission denied/)
    await expect(as(db, null, `select * from explain_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)).rejects.toThrow(/permission denied/)
  })
  it('cannot read profiles', async () => {
    await expect(as(db, null, 'select * from profiles')).rejects.toThrow(/permission denied/)
  })
})

describe('signed in user', () => {
  it('reads addresses and searches with the slice 1 results', async () => {
    expect(await as(db, A, 'select key from addresses')).toHaveLength(10)
    const rows = await as(db, A, `select owner_name from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
    expect(rows.map((r) => r.owner_name)).toEqual(['Filip T.', 'Marija K.', 'Ivan P.'])
  })

  it('creates and updates only their own profile', async () => {
    await as(db, A, `insert into profiles (auth_user_id, display_name) values ($1, 'Marko S.')`, [A])
    expect(await as(db, A, 'select display_name from profiles')).toEqual([{ display_name: 'Marko S.' }])
    await as(db, A, `update profiles set car = 'Škoda Fabia, bijela', plate = 'zg 1234-ab'`)
    expect(await as(db, A, 'select car, plate from profiles')).toEqual([{ car: 'Škoda Fabia, bijela', plate: 'ZG 1234-AB' }])
  })

  it('does not see or change other profiles', async () => {
    const seen = await as(db, A, 'select auth_user_id from profiles')
    expect(seen.map((r) => r.auth_user_id)).toEqual([A])
    await as(db, A, `update profiles set display_name = 'Hacked' where auth_user_id = $1`, [B])
    const { rows } = await db.query<any>('select display_name from profiles where auth_user_id = $1', [B])
    expect(rows[0].display_name).toBe('Bruno B.')
  })

  it('cannot create a profile for someone else', async () => {
    await db.exec(`delete from profiles where auth_user_id = '${B}'`)
    try {
      await expect(
        as(db, A, `insert into profiles (auth_user_id, display_name) values ($1, 'Lažni B.')`, [B]),
      ).rejects.toThrow(/row-level security|permission denied/)
    } finally {
      await db.exec(`insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.')`)
    }
  })

  it('cannot set their own rating or ride count', async () => {
    await expect(as(db, A, `update profiles set rating = 5, rides = 999`)).rejects.toThrow(/permission denied/)
  })

  it('cannot read routes, stops or plates', async () => {
    await expect(as(db, A, 'select plate from routes')).rejects.toThrow(/permission denied/)
    await expect(as(db, A, 'select * from route_stops')).rejects.toThrow(/permission denied/)
    const cols = await as(db, A, `select * from explain_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
    expect(Object.keys(cols[0])).not.toContain('plate')
    expect(JSON.stringify(cols)).not.toMatch(/ZG \d{4}-[A-Z]{2}/)
  })

  it('cannot change or empty tables', async () => {
    await expect(as(db, A, 'delete from addresses')).rejects.toThrow(/permission denied/)
    await expect(as(db, A, 'truncate addresses')).rejects.toThrow(/permission denied/)
    await expect(as(db, A, 'delete from profiles')).rejects.toThrow(/permission denied/)
  })

  it('cannot read or write cancelled dates directly, nor call free_seats', async () => {
    await expect(as(db, A, 'select * from route_cancellations')).rejects.toThrow(/permission denied/)
    await expect(
      as(db, A, `insert into route_cancellations (route_id, ride_date) values ('r1', '2027-01-04')`),
    ).rejects.toThrow(/permission denied/)
    await expect(as(db, A, `select free_seats('r1', '2027-01-04')`)).rejects.toThrow(/permission denied/)
  })
})

describe('profile rules', () => {
  const insert = (name: string, car: string | null = null, plate: string | null = null) =>
    db.query(`insert into profiles (display_name, car, plate) values ($1, $2, $3)`, [name, car, plate])

  it('name must be 2 to 40 characters', async () => {
    await expect(insert('M')).rejects.toThrow(/check/)
    await expect(insert('x'.repeat(41))).rejects.toThrow(/check/)
    await expect(insert('  ')).rejects.toThrow(/check/)
  })

  it('car and plate go together', async () => {
    await expect(insert('Ana A.', 'Fiat Panda', null)).rejects.toThrow(/check/)
    await expect(insert('Ana A.', null, 'ZG 1111-AA')).rejects.toThrow(/check/)
    await expect(insert('Ana A.', ' ', 'ZG 1111-AA')).rejects.toThrow(/check/)
  })
})

describe('search rules that depend on the user', () => {
  it('own route is not shown, with the reason', async () => {
    const me = (await as(db, A, 'select id from profiles'))[0].id
    const { rows } = await db.query<any>(`select owner_id from routes where id = 'r13'`)
    await db.query(`update routes set owner_id = $1 where id = 'r13'`, [me])
    try {
      const ex = await as(db, A, `select route_id, shown, reasons from explain_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
      const r13 = ex.find((r) => r.route_id === 'r13')
      expect(r13.shown).toBe(false)
      expect(r13.reasons).toContain('Tvoja vlastita ruta')
      // Someone else still sees it.
      const forB = await as(db, B, `select route_id from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
      expect(forB.map((r) => r.route_id)).toContain('r13')
    } finally {
      await db.query(`update routes set owner_id = $1 where id = 'r13'`, [rows[0].owner_id])
    }
  })

  it('driver without a rating comes back with an empty rating', async () => {
    const { rows } = await db.query<any>(
      `select p.id, p.rating from profiles p join routes r on r.owner_id = p.id where r.id = 'r13'`,
    )
    await db.query(`update profiles set rating = null where id = $1`, [rows[0].id])
    try {
      const res = await as(db, A, `select route_id, rating from match_routes(${P.o1}, ${P.d1}, '2027-01-04', 450)`)
      expect(res.find((r) => r.route_id === 'r13').rating).toBeNull()
    } finally {
      await db.query(`update profiles set rating = $2 where id = $1`, [rows[0].id, rows[0].rating])
    }
  })
})
