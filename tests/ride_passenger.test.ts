// Slice 5b: the passenger follows the ride (SPEC-slice-5.md, "Provjera" 3, 6 and 7).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, freshDb, SEED_POINTS } from './db'
import { isoDate } from '../src/format'

const M = '00000000-0000-4000-a000-0000000000b1' // Marko, passenger here
const B = '00000000-0000-4000-a000-0000000000b2' // another real user
const D = '00000000-0000-4000-a000-0000000000b3' // a real driver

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

let db: PGlite
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id) values ('${M}'), ('${B}'), ('${D}');
    insert into profiles (auth_user_id, display_name) values ('${M}', 'Marko S.'), ('${B}', 'Bruno B.');
    insert into profiles (auth_user_id, display_name, car, plate) values ('${D}', 'Dora D.', 'Kia Rio, plava', 'ZG 5555-DD');`)
}, 60_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await db.exec(`delete from ride_requests; delete from ride_runs;
    delete from routes where owner_id = (select id from profiles where auth_user_id = '${D}');`)
})

// Marko's confirmed seat on r13 (Filip T., made up): Ozaljska 38 at 7:30, off at Radnička cesta 60 (+18 min).
async function confirmed() {
  const id = (await as(db, M, `select request_ride('r13', $1::date, 0, 1) as id`, [MON]))[0].id as string
  await as(db, M, `select sim_driver_decide($1, 'accept')`, [id])
  return id
}
const mine = (id: string) => as(db, M, `select * from my_requests() where id = $1`, [id]).then((r) => r[0])
const step = (id: string, s: string, user = M) => as(db, user, `select sim_ride_step($1, $2)`, [id, s])
const minutesTo = (t: Date) => Math.round((new Date(t).getTime() - Date.now()) / 60_000)

describe('test panel "Simuliraj vožnju"', () => {
  it('walks a confirmed ride through every step', async () => {
    const id = await confirmed()
    expect(await mine(id)).toMatchObject({ status: 'accepted', phase: 'confirmed', eta: null })

    await step(id, 'start')
    let r = await mine(id)
    expect(r.phase).toBe('on_way')
    expect(minutesTo(r.eta)).toBe(6)

    await step(id, 'next')
    r = await mine(id)
    expect(r.phase).toBe('near')
    expect(minutesTo(r.eta)).toBe(2)

    await step(id, 'next')
    expect((await mine(id)).phase).toBe('at_stop')
    await expect(as(db, M, `select cancel_request($1)`, [id])).rejects.toThrow('Vozač je već na tvojoj točki.')

    await step(id, 'next')
    r = await mine(id)
    expect(r.phase).toBe('riding')
    expect(minutesTo(r.eta)).toBe(18)

    await step(id, 'next')
    expect(await mine(id)).toMatchObject({ status: 'accepted', phase: 'arrived' })

    await step(id, 'finish')
    expect(await mine(id)).toMatchObject({ status: 'completed', rode: true, phase: 'arrived', seen: false })
    await as(db, M, `select mark_seen($1)`, [id])
    expect(await mine(id)).toBeUndefined()
  })

  it('can be cancelled while the driver is on the way', async () => {
    const id = await confirmed()
    await step(id, 'start')
    await step(id, 'next')
    await as(db, M, `select cancel_request($1)`, [id])
    expect((await db.query<any>(`select status from ride_requests where id = $1`, [id])).rows[0].status).toBe('cancelled')
  })

  it('works only for my confirmed ride with a made-up driver', async () => {
    const id = await confirmed()
    await expect(step(id, 'start', B)).rejects.toThrow('Zahtjev nije tvoj.')
    await expect(step(id, 'next')).rejects.toThrow('Vožnja još nije krenula.')
    await step(id, 'start')
    await expect(step(id, 'start')).rejects.toThrow('Vožnja je već krenula.')
    await step(id, 'finish')
    await expect(step(id, 'next')).rejects.toThrow('Vožnja je završena.')

    // A ride with a real driver.
    await db.exec(`update routes set owner_id = (select id from profiles where auth_user_id = '${D}') where id = 'r12'`)
    try {
      const real = (await as(db, M, `select request_ride('r12', $1::date, 0, 1) as id`, [MON]))[0].id
      await db.exec(`update ride_requests set status = 'accepted' where id = '${real}'`)
      await expect(step(real, 'start')).rejects.toThrow('Testna ploča radi samo s izmišljenim vozačima.')
    } finally {
      await db.exec(`update routes set owner_id = '00000000-0000-4000-8000-000000000012' where id = 'r12'`)
    }
    await expect(as(db, null, `select sim_ride_step(gen_random_uuid(), 'start')`)).rejects.toThrow(/permission denied/)
  })
})

// A ride today must leave before midnight: skip these close to it.
const now = new Date()
const lateEvening = now.getHours() * 60 + now.getMinutes() + 35 >= 24 * 60

describe.skipIf(lateEvening)('a real driver', () => {
  // Dora's route today, leaving in 10 minutes; Marko boards at the first stop.
  async function todayRide(leaveIn: number) {
    const nowMin = (await db.query<any>(`select (extract(hour from now() at time zone 'Europe/Zagreb') * 60
      + extract(minute from now() at time zone 'Europe/Zagreb'))::int as m`)).rows[0].m
    const route = (await as(db, D, `select publish_route($1::jsonb, '{0,1,2,3,4,5,6}', $2, null, 3, 200) as id`, [
      JSON.stringify([{ name: 'Ozaljska 20', ...SEED_POINTS.o1 }, { name: 'Radnička cesta 80', ...SEED_POINTS.d1 }]), nowMin + leaveIn,
    ]))[0].id as string
    const today = (await db.query<any>(`select today_zg()::text as d`)).rows[0].d
    const id = (await as(db, M, `select request_ride($1, $2::date, 0, 1) as id`, [route, today]))[0].id as string
    await as(db, D, `select decide_request($1, true)`, [id])
    return { route, today, id }
  }

  it('estimates arrival from the plan when the driver leaves early', async () => {
    const { route, today, id } = await todayRide(10)
    await as(db, D, `select start_ride($1, $2::date)`, [route, today])
    const r = await mine(id)
    expect(r.phase).toBe('on_way')
    expect(Math.abs(minutesTo(r.eta) - 10)).toBeLessThanOrEqual(1)
  })

  it('says the driver is near within 3 minutes, and follows the stops', async () => {
    const { route, today, id } = await todayRide(2)
    await as(db, D, `select start_ride($1, $2::date)`, [route, today])
    expect((await mine(id)).phase).toBe('near')
    await as(db, D, `select arrive_at_stop($1, $2::date, 0)`, [route, today])
    expect((await mine(id)).phase).toBe('at_stop')
    await as(db, D, `select depart_stop($1, $2::date)`, [route, today])
    expect((await mine(id)).phase).toBe('riding')
    await as(db, D, `select finish_ride($1, $2::date, $3::uuid[])`, [route, today, [id]])
    expect(await mine(id)).toMatchObject({ status: 'completed', rode: false, phase: 'no_show' })
  })

  it('the passenger does not see other passengers of the ride', async () => {
    const { id } = await todayRide(30)
    const r = await mine(id)
    expect(Object.keys(r)).not.toContain('passengers')
  })
})
