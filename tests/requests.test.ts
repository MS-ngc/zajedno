// Slice 4a: ride requests from the passenger side (SPEC-slice-4.md, "Provjera" 1 to 6 and 9).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, SEED_POINTS } from './db'
import { isoDate } from '../src/format'

const M = '00000000-0000-4000-a000-0000000000e1' // Marko, passenger and driver
const B = '00000000-0000-4000-a000-0000000000e2' // another real user
const FILIP = '00000000-0000-4000-8000-000000000013' // made-up driver of r13 (1 seat)

// Requests need a ride in the future, so dates are counted from today:
// the next Monday at least one day ahead, and the Tuesday after it.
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
const TUE = day(mondayOffset + 1)

const o1 = SEED_POINTS.o1
const d1 = SEED_POINTS.d1

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${M}'), ('${B}');
    insert into profiles (auth_user_id, display_name, car, plate) values ('${M}', 'Marko S.', 'Škoda Fabia, bijela', 'ZG 1234-AB');
    insert into profiles (auth_user_id, display_name) values ('${B}', 'Bruno B.');`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await db.exec(`delete from ride_requests; delete from route_cancellations;
    update routes set active = true, days = '{0,1,2,3,4}', dep_min = 450 where id = 'r13';`)
})

const request = (user: string, route: string, date: string, b = 0, a = 1) =>
  as(db, user, `select request_ride($1, $2::date, $3, $4) as id`, [route, date, b, a]).then((r) => r[0].id as string)
const mine = (user: string) => as(db, user, `select * from my_requests()`)
const explain = (user: string, date: string) =>
  as(db, user, `select route_id, shown, reasons, seats, request_status from explain_routes($1, $2, $3, $4, $5::date, 450)`,
    [o1.lat, o1.lng, d1.lat, d1.lng, date]).then((rows) => Object.fromEntries(rows.map((r) => [r.route_id, r])))
const sim = (user: string, id: string, outcome: string) =>
  as(db, user, `select sim_driver_decide($1, $2)`, [id, outcome])
const status = async (id: string) => (await db.query<any>(`select status from ride_requests where id = $1`, [id])).rows[0].status

describe('sending a request', () => {
  it('creates a pending request and the ride stays visible, marked as sent', async () => {
    const id = await request(M, 'r13', MON)
    expect(await status(id)).toBe('pending')
    const [r] = await mine(M)
    expect(r).toMatchObject({ id, route_id: 'r13', status: 'pending', owner_name: 'Filip T.', board_stop: 'Ozaljska 38',
      alight_stop: 'Radnička cesta 60', board_min: 450, price_cents: 300, plate: null, simulated: true })
    const ex = await explain(M, MON)
    expect(ex.r13).toMatchObject({ shown: true, request_status: 'pending', seats: 1 })
  })

  it('waits at most 15 minutes, or until the boarding time', async () => {
    const { rows } = await db.query<any>(`select
      request_deadline('2027-01-04 07:00+01', '2027-01-04', 450) = '2027-01-04 07:15+01' as a,
      request_deadline('2027-01-04 07:20+01', '2027-01-04', 450) = '2027-01-04 07:30+01' as b`)
    expect(rows[0]).toEqual({ a: true, b: true })
  })

  it('allows only one pending request at a time', async () => {
    await request(M, 'r13', MON)
    await expect(request(M, 'r1', MON, 0, 2)).rejects.toThrow('Već čekaš odgovor na jedan zahtjev.')
  })

  it('refuses a second request for the same ride', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'accept')
    await expect(request(M, 'r13', MON)).rejects.toThrow('Već imaš zahtjev za tu vožnju.')
  })

  it('refuses own route, a cancelled day, a day the route does not run and wrong stops', async () => {
    await db.exec(`update routes set owner_id = (select id from profiles where auth_user_id = '${M}') where id = 'r12'`)
    try {
      await expect(request(M, 'r12', MON)).rejects.toThrow('Ne možeš poslati zahtjev za svoju rutu.')
    } finally {
      await db.exec(`update routes set owner_id = '00000000-0000-4000-8000-000000000012' where id = 'r12'`)
    }
    await db.exec(`insert into route_cancellations (route_id, ride_date) values ('r13', '${MON}')`)
    await expect(request(M, 'r13', MON)).rejects.toThrow('Vozač je otkazao taj dan.')
    await expect(request(M, 'r13', day(mondayOffset + 5))).rejects.toThrow('Ruta taj dan ne vozi.')
    await expect(request(M, 'r13', TUE, 1, 0)).rejects.toThrow('Ukrcaj i iskrcaj nisu točke te rute.')
    await expect(request(M, 'r13', TUE, 0, 5)).rejects.toThrow('Ukrcaj i iskrcaj nisu točke te rute.')
    await db.exec(`update routes set active = false where id = 'r13'`)
    await expect(request(M, 'r13', TUE)).rejects.toThrow('Vožnja više nije dostupna.')
  })

  it('refuses a ride that has already left, and dates more than two weeks ahead', async () => {
    await db.exec(`update routes set days = '{0,1,2,3,4,5,6}', dep_min = 0 where id = 'r13'`)
    const today = (await db.query<any>(`select (now() at time zone 'Europe/Zagreb')::date::text as d`)).rows[0].d
    await expect(request(M, 'r13', today)).rejects.toThrow('Ta vožnja je već krenula.')
    await expect(request(M, 'r13', day(20))).rejects.toThrow('Zahtjev možeš poslati za sljedeća dva tjedna.')
  })

  it('needs a profile and a signed-in user', async () => {
    await expect(as(db, null, `select request_ride('r13', '${MON}', 0, 1)`)).rejects.toThrow(/permission denied/)
    await expect(as(db, null, `select * from my_requests()`)).rejects.toThrow(/permission denied/)
    await expect(as(db, null, `select sim_driver_decide(gen_random_uuid(), 'accept')`)).rejects.toThrow(/permission denied/)
    await expect(as(db, M, `select * from ride_requests`)).rejects.toThrow(/permission denied/)
  })
})

describe('the driver answers', () => {
  it('accepting takes a seat on that date only, and shows the plate', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'accept')
    expect(await status(id)).toBe('accepted')
    // Bruno no longer finds r13 on Monday: its only seat is taken.
    const ex = await explain(B, MON)
    expect(ex.r13.shown).toBe(false)
    expect(ex.r13.reasons).toContain('Nema slobodnih mjesta')
    expect((await explain(B, TUE)).r13).toMatchObject({ shown: true, seats: 1 })
    // Marko still sees his ride, marked as confirmed.
    expect((await explain(M, MON)).r13).toMatchObject({ shown: true, request_status: 'accepted' })
    const [r] = await mine(M)
    expect(r).toMatchObject({ status: 'accepted', plate: 'ZG 2640-YZ', car: 'Mazda 3, crvena', seen: false })
  })

  it('accepting is refused when the seat is gone', async () => {
    const id = await request(M, 'r13', MON)
    await db.exec(`insert into ride_requests (route_id, ride_date, passenger_id, board_seq, alight_seq, board_min, status, expires_at)
      values ('r13', '${MON}', (select id from profiles where auth_user_id = '${B}'), 0, 1, 450, 'accepted', now())`)
    await expect(sim(M, id, 'accept')).rejects.toThrow('Nema više slobodnih mjesta za taj dan.')
  })

  it('a declined ride is hidden for that passenger on that date', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'decline')
    expect(await status(id)).toBe('declined')
    const ex = await explain(M, MON)
    expect(ex.r13.shown).toBe(false)
    expect(ex.r13.reasons).toContain('Vozač je odbio tvoj zahtjev')
    expect((await explain(M, TUE)).r13.shown).toBe(true)
    expect((await explain(B, MON)).r13.shown).toBe(true)
    await expect(request(M, 'r13', MON)).rejects.toThrow('Za tu vožnju ne možeš ponovno poslati zahtjev.')
  })

  it('an unanswered request expires after 15 minutes', async () => {
    const id = await request(M, 'r13', MON)
    await db.exec(`update ride_requests set created_at = now() - interval '16 minutes', expires_at = now() - interval '1 minute'`)
    // Search already treats it as expired; the next call that writes stores it.
    expect((await explain(M, MON)).r13.reasons).toContain('Vozač nije odgovorio na tvoj zahtjev')
    const [r] = await mine(M)
    expect(r).toMatchObject({ id, status: 'expired', seen: false })
    expect(await status(id)).toBe('expired')
    // The pending slot is free again.
    await request(M, 'r1', MON, 0, 2)
  })

  it('the test panel can let a request expire', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'expire')
    expect(await status(id)).toBe('expired')
    await expect(sim(M, id, 'accept')).rejects.toThrow('Zahtjev više ne čeka odgovor.')
  })

  it('the test panel works only for my requests to made-up drivers', async () => {
    const id = await request(M, 'r13', MON)
    await expect(sim(B, id, 'accept')).rejects.toThrow('Zahtjev nije tvoj.')
    // r13 driven by a real user: the panel may not answer for them.
    await db.exec(`update profiles set auth_user_id = null where display_name = 'Bruno B.';`
      + ` update profiles set auth_user_id = '${B}' where id = '${FILIP}';`)
    try {
      await expect(sim(M, id, 'accept')).rejects.toThrow('Testna ploča radi samo s izmišljenim vozačima.')
    } finally {
      await db.exec(`update profiles set auth_user_id = null where id = '${FILIP}';`
        + ` update profiles set auth_user_id = '${B}' where display_name = 'Bruno B.';`)
    }
  })
})

describe('the passenger cancels or reads the answer', () => {
  it('cancelling an accepted ride gives the seat back, and the ride can be asked for again', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'accept')
    await as(db, M, `select cancel_request($1)`, [id])
    expect(await status(id)).toBe('cancelled')
    expect((await explain(B, MON)).r13).toMatchObject({ shown: true, seats: 1 })
    expect(await mine(M)).toEqual([])
    const again = await request(M, 'r13', MON)
    expect(again).toBe(id)
    expect(await status(id)).toBe('pending')
  })

  it('only my own request can be cancelled, and not after the ride has left', async () => {
    const id = await request(M, 'r13', MON)
    await expect(as(db, B, `select cancel_request($1)`, [id])).rejects.toThrow('Zahtjev nije tvoj.')
    await sim(M, id, 'decline')
    await expect(as(db, M, `select cancel_request($1)`, [id])).rejects.toThrow('Taj zahtjev se više ne može otkazati.')
    await db.exec(`update ride_requests set status = 'accepted', ride_date = (now() at time zone 'Europe/Zagreb')::date, board_min = 0`)
    await expect(as(db, M, `select cancel_request($1)`, [id])).rejects.toThrow('Vožnja je već krenula.')
  })

  it('an answer is shown until it is marked as seen', async () => {
    const id = await request(M, 'r13', MON)
    await sim(M, id, 'decline')
    expect((await mine(M))[0]).toMatchObject({ status: 'declined', seen: false })
    await as(db, B, `select mark_seen($1)`, [id]) // someone else's: no effect
    expect((await mine(M))[0].seen).toBe(false)
    await as(db, M, `select mark_seen($1)`, [id])
    // A seen answer that is not a ride any more leaves the list.
    expect(await mine(M)).toEqual([])
  })

  it('Bruno does not see Marko\'s requests', async () => {
    await request(M, 'r13', MON)
    expect(await mine(B)).toEqual([])
  })
})
