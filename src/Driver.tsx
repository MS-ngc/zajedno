import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  cancelRideDay, decideRequest, myRoutes, publishRoute, restoreRideDay, routeRequests, setRouteActive, simExpire,
  simPassengerRequest, simTodayPassenger, stopCandidates, stopsAlong, testAddresses, todayRides,
  UserError, type Candidate, type IncomingRequest, type MyRoute, type Profile, type TodayRide,
} from './api'
import { AddressField } from './AddressField'
import { DriverRide } from './DriverRide'
import { DAYS, dateOptions, dateText, daysText, eur, hm, rating, weekday } from './format'
import { Icon } from './icons'
import type { Place } from './places'
import { RouteMap } from './RouteMap'

type Props = { top: ReactNode; profile: Profile; onOpenProfile: () => void }

const message = (e: unknown) => (e instanceof UserError ? e.message : 'Nešto nije uspjelo. Pokušaj ponovno.')

/** Nudim vožnju: Moje rute, Nova ruta (five steps) and the confirmation. */
export function Driver({ top, profile, onOpenProfile }: Props) {
  const [screen, setScreen] = useState<'list' | 'new' | 'done' | 'ride'>('list')
  const [today, setToday] = useState<TodayRide[]>([])
  const [ride, setRide] = useState<TodayRide | null>(null)
  const [routes, setRoutes] = useState<MyRoute[] | null>(null)
  const [reqs, setReqs] = useState<IncomingRequest[]>([])
  const [error, setError] = useState('')
  const [panel, setPanel] = useState({ busy: false, error: '' })

  const loadReqs = () => {
    todayRides().then(setToday, (e) => setError(message(e)))
    return routeRequests().then(setReqs, (e) => setError(message(e)))
  }
  const load = () => {
    loadReqs()
    return myRoutes().then((r) => { setRoutes(r); setError('') }, (e) => setError(message(e)))
  }
  useEffect(() => { load() }, [])

  // New requests arrive while the list is open: check every 10 seconds and on return to the app.
  useEffect(() => {
    if (screen !== 'list') return
    const t = setInterval(loadReqs, 10_000)
    const onShow = () => document.visibilityState === 'visible' && loadReqs()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [screen])

  async function testPanel(f: () => Promise<void>) {
    setPanel({ busy: true, error: '' })
    try {
      await f()
      await loadReqs()
      setPanel({ busy: false, error: '' })
    } catch (e) {
      setPanel({ busy: false, error: message(e) })
    }
  }

  const pending = reqs.filter((q) => q.status === 'pending').length

  if (screen === 'ride' && ride) {
    return <DriverRide routeId={ride.route_id} date={ride.ride_date} onBack={() => { setScreen('list'); load() }} />
  }
  if (screen === 'new') return <NewRoute onBack={() => setScreen('list')} onDone={() => { setScreen('done'); load() }} />
  if (screen === 'done') {
    return (
      <main className="screen">
        <div className="appbar"><h1>Ruta objavljena</h1></div>
        <div className="empty">
          <div className="ico"><Icon.ok /></div>
          <h2>Ruta je aktivna</h2>
          <p>Putnici je sada mogu naći.</p>
        </div>
        <div className="foot"><button className="btn" onClick={() => setScreen('list')}>Moje rute</button></div>
      </main>
    )
  }

  return (
    <main className="screen">
      {top}
      <div className="appbar"><h1>Moje rute</h1></div>
      <div className="body">
        {error && <p className="err" role="alert">{error}</p>}
        {routes && !routes.length && <p className="muted">Još nemaš objavljenih ruta.</p>}
        {today.map((t) => (
          <button key={t.route_id} type="button" className="card" onClick={() => { setRide(t); setScreen('ride') }}>
            <div className="row">
              <div className="grow">
                <div className="name">Današnja vožnja{t.started ? ' · u tijeku' : ''}</div>
                <div className="muted">
                  {dateText(t.ride_date).split(' ')[0]} · {hm(t.dep_min)} · {t.passengers} {t.passengers === 1 ? 'putnik' : 'putnika'}
                </div>
                <div className="muted">{t.first_stop} → {t.last_stop}</div>
              </div>
              <span className="pill">Otvori</span>
            </div>
          </button>
        ))}
        {reqs.length > 0 && <div className="sect">Zahtjevi{pending ? ` (${pending})` : ''}</div>}
        {reqs.map((q) => <RequestCard key={q.id} req={q} onChanged={load} />)}
        {routes && routes.length > 0 && reqs.length > 0 && <div className="sect">Rute</div>}
        {routes?.map((r) => <RouteCard key={r.id} route={r} reqs={reqs.filter((q) => q.route_id === r.id)} onChanged={load} />)}
        <div className="testpanel">
          <h2>Testna ploča: Simuliraj putnika</h2>
          <p>"Novi zahtjev": izmišljeni putnik traži mjesto na tvojoj najbližoj vožnji. "Putnik za danas": odmah potvrđeno mjesto na današnjoj vožnji, u bilo koje doba dana. Mijenja stvarne podatke u bazi.</p>
          <div className="pb">
            <button className="p" disabled={panel.busy} onClick={() => testPanel(simPassengerRequest)}>Novi zahtjev</button>
            <button disabled={panel.busy || !pending} onClick={() => testPanel(simExpire)}>Istek 15 min</button>
            <button disabled={panel.busy} onClick={() => testPanel(simTodayPassenger)}>Putnik za danas</button>
          </div>
          {panel.error && <p className="err" role="alert">{panel.error}</p>}
        </div>
      </div>
      <div className="foot">
        {profile.car ? (
          <button className="btn" onClick={() => setScreen('new')}>Nova ruta</button>
        ) : (
          <>
            <p className="muted">Za objavu rute dodaj auto u profilu.</p>
            <button className="btn" onClick={onOpenProfile}>Otvori profil</button>
          </>
        )}
      </div>
    </main>
  )
}

const DECIDED: Partial<Record<IncomingRequest['status'], [string, string]>> = {
  accepted: ['Prihvaćeno', 'ok'],
  declined: ['Odbijeno', 'err'],
  expired: ['Isteklo bez odgovora', 'err'],
  cancelled: ['Putnik je otkazao', 'muted'],
}

/** "Ivana M. traži mjesto" with Odbij and Prihvati, or the decision once made. */
function RequestCard({ req: q, onChanged }: { req: IncomingRequest; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const left = Math.max(1, Math.ceil((Date.parse(q.expires_at) - Date.now()) / 60_000))
  const done = DECIDED[q.status]

  async function decide(accept: boolean) {
    setBusy(true)
    setError('')
    try {
      await decideRequest(q.id, accept)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      onChanged()
    }
  }

  return (
    <div className="card">
      <div className="row">
        <div className="av" aria-hidden="true">{q.passenger_name[0]}</div>
        <div className="grow">
          <div className="name">{q.passenger_name} traži mjesto</div>
          <div className="muted">
            {q.rating == null ? 'Nova osoba' : `★ ${rating(q.rating)}`} · {dateText(q.ride_date)} u {hm(q.board_min)}
          </div>
        </div>
      </div>
      <div className="muted">{q.board_stop} → {q.alight_stop}</div>
      {q.status === 'pending' ? (
        <>
          <div className="muted">Odgovori u {left} min</div>
          <div className="two">
            <button className="btn sec small" disabled={busy} onClick={() => decide(false)}>Odbij</button>
            <button className="btn small" disabled={busy} onClick={() => decide(true)}>Prihvati</button>
          </div>
        </>
      ) : (
        done && <div className={done[1]} style={{ fontWeight: 600 }}>{done[0]}</div>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  )
}

/** The route's next ride from now: today if it has not left yet, else the next day it drives. */
function nextRide(r: MyRoute): string | undefined {
  const now = new Date()
  const nowMin = now.getHours() * 60 + now.getMinutes()
  return dateOptions(now)
    .find((d, i) => r.days.includes(weekday(d.value)) && !r.cancelled.includes(d.value) && (i > 0 || r.dep_min > nowMin))?.value
}

function RouteCard({ route: r, reqs, onChanged }: { route: MyRoute; reqs: IncomingRequest[]; onChanged: () => void }) {
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const first = r.stops[0]?.name
  const last = r.stops[r.stops.length - 1]?.name
  const free = dateOptions().filter((d) => r.days.includes(weekday(d.value)) && !r.cancelled.includes(d.value))
  const booked = (date?: string) => reqs.filter((q) => q.status === 'accepted' && (!date || q.ride_date === date)).length
  const next = r.active ? nextRide(r) : undefined
  // Passengers are told when the driver cancels, so ask first.
  const sure = (n: number) => !n || confirm(`Imaš ${n === 1 ? '1 potvrđenog putnika' : `${n} potvrđenih putnika`}. Otkazati?`)

  async function run(f: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await f()
      onChanged()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <div className="row">
        <div className="grow">
          <div className="name">{first} → {last}</div>
          <div className="muted">{daysText(r.days)} · {hm(r.dep_min)}</div>
        </div>
        <div className="row">
          <span className="muted">Aktivna</span>
          <button
            className={`sw${r.active ? ' on' : ''}`}
            role="switch"
            aria-checked={r.active}
            aria-label={`Aktivna: ${first} → ${last}, ${hm(r.dep_min)}`}
            disabled={busy}
            onClick={() => (!r.active || sure(booked())) && run(() => setRouteActive(r.id, !r.active))}
          />
        </div>
      </div>
      <div className="muted">{eur(r.price_cents)} po osobi · {r.seats} mjesta · {r.car}</div>
      {next && <div className="muted">{dateText(next)}: {booked(next)} od {r.seats} zauzeto</div>}
      {r.cancelled.map((d) => (
        <div key={d} className="cancelled">
          <span>Ne vozi: {dateText(d)}</span>
          <button className="linkbtn" disabled={busy} onClick={() => run(() => restoreRideDay(r.id, d))}>Vrati</button>
        </div>
      ))}
      {r.active && (
        picking ? (
          <>
            <div className="muted">Koji dan ne voziš?</div>
            <div className="chips">
              {free.map((d) => (
                <button key={d.value} className="chip small" disabled={busy}
                  onClick={() => sure(booked(d.value)) && run(async () => { await cancelRideDay(r.id, d.value); setPicking(false) })}>
                  {dateText(d.value)}
                </button>
              ))}
            </div>
            <button className="linkbtn" onClick={() => setPicking(false)}>Odustani</button>
          </>
        ) : (
          free.length > 0 && <button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setPicking(true)}>Otkaži dan</button>
        )
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  )
}

// ---------- Nova ruta ----------

type W = {
  from: Place | null
  to: Place | null
  board: Place | null
  alight: Place | null
  mids: Place[]
  days: number[]
  time: string
  ret: boolean
  rtime: string
  seats: number
  price: number // cents
}

const STEPS = ['Relacija', 'Točke', 'Vrijeme', 'Cijena', 'Pregled']
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const same = (a: Place | null, b: Place | null) => !!a && !!b && a.name === b.name && a.lat === b.lat && a.lng === b.lng

function NewRoute({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [i, setI] = useState(0)
  const [w, setW] = useState<W>({
    from: null, to: null, board: null, alight: null, mids: [],
    days: [0, 1, 2, 3, 4], time: '07:30', ret: true, rtime: '16:30', seats: 3, price: 250,
  })
  const [tests, setTests] = useState<Place[]>([])
  const [near, setNear] = useState<{ board: Candidate[]; alight: Candidate[] } | null>(null)
  const [along, setAlong] = useState<Place[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<W>) => { setW((x) => ({ ...x, ...p })); setError('') }

  useEffect(() => { testAddresses().then(setTests, () => {}) }, [])

  // Step 2: the address itself and existing pickup points within 1 km, for both ends.
  useEffect(() => {
    if (i !== 1 || !w.from || !w.to) return
    const own = (p: Place): Candidate => ({ ...p, walk_m: 0, hint: 'Tvoja adresa' })
    const list = (p: Place, c: Candidate[]) => [own(p), ...c.filter((x) => x.name !== p.name)]
    setNear(null)
    Promise.all([stopCandidates(w.from), stopCandidates(w.to)]).then(
      ([b, a]) => {
        const n = { board: list(w.from!, b), alight: list(w.to!, a) }
        setNear(n)
        setW((x) => ({ ...x, board: x.board ?? n.board[0], alight: x.alight ?? n.alight[0] }))
      },
      (e) => setError(message(e)),
    )
  }, [i, w.from, w.to])

  // Points along the way depend on boarding and alighting.
  useEffect(() => {
    setAlong([])
    if (!w.board || !w.alight) return
    stopsAlong(w.board, w.alight).then(
      (s) => setAlong(s.filter((x) => x.name !== w.board!.name && x.name !== w.alight!.name)),
      () => {},
    )
  }, [w.board, w.alight])

  // Same array while nothing changes, so the map does not re-fit on every render.
  const route = useMemo(
    () => (w.board && w.alight ? [w.board, ...along.filter((m) => w.mids.some((x) => same(x, m))), w.alight] : []),
    [w.board, w.alight, w.mids, along],
  )

  function next() {
    if (i === 0 && (!w.from || !w.to)) return setError('Odaberi adresu s popisa za Odakle i Kamo.')
    if (i === 1 && (!w.board || !w.alight)) return setError('Odaberi točku ukrcaja i iskrcaja.')
    if (i === 2 && !w.days.length) return setError('Odaberi barem jedan dan.')
    if (i === 2 && (!w.time || (w.ret && !w.rtime))) return setError('Upiši vrijeme polaska.')
    if (i < 4) { setI(i + 1); setError(''); return }
    publish()
  }

  async function publish() {
    setBusy(true)
    setError('')
    try {
      await publishRoute({
        points: route, days: w.days, dep_min: toMin(w.time), return_dep_min: w.ret ? toMin(w.rtime) : null,
        seats: w.seats, price_cents: w.price,
      })
      onDone()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const changePrice = (d: number) => {
    const p = w.price + d
    if (p < 100) return setError('Najniža cijena je 1,00 €.')
    if (p > 400) return setError('Najviša cijena je 4,00 €.')
    set({ price: p })
  }

  const pickList = (opts: Candidate[] | undefined, key: 'board' | 'alight') =>
    !opts ? <div className="muted">Tražim točke…</div> : opts.map((o) => (
      <button key={`${o.name}-${o.lat}`} className={`pick${same(w[key], o) ? ' on' : ''}`} aria-pressed={same(w[key], o)}
        onClick={() => set({ [key]: o, mids: [] })}>
        <span className="dot" />
        <span className="grow"><b>{o.name}</b><br /><span className="muted">{o.walk_m === 0 ? 'Tvoja adresa' : `${o.walk_m} m od adrese`}</span></span>
      </button>
    ))

  return (
    <main className="screen">
      <div className="appbar">
        <button className="ib" aria-label="Natrag" onClick={() => (i === 0 ? onBack() : (setI(i - 1), setError('')))}><Icon.back /></button>
        <h1>Nova ruta<span className="sub">Korak {i + 1} od 5 · {STEPS[i]}</span></h1>
      </div>
      <div style={{ padding: '0 16px' }}><div className="bar"><i style={{ width: `${(i + 1) * 20}%` }} /></div></div>
      <div className="body">
        {i === 0 && (
          <>
            <AddressField label="Odakle" value={w.from} onChange={(p) => set({ from: p, board: null, mids: [] })} testPlaces={tests} />
            <AddressField label="Kamo" value={w.to} onChange={(p) => set({ to: p, alight: null, mids: [] })} testPlaces={tests} />
            <p className="attr">Adrese: © OpenStreetMap</p>
          </>
        )}

        {i === 1 && w.from && w.to && (
          <>
            <RouteMap from={w.from} to={w.to} route={route} />
            <div className="step">Točka ukrcaja</div>
            {pickList(near?.board, 'board')}
            <div className="step" style={{ marginTop: 6 }}>Točka iskrcaja</div>
            {pickList(near?.alight, 'alight')}
            <div className="step" style={{ marginTop: 6 }}>Usputne točke (neobavezno)</div>
            <div className="muted">Putnici mogu ući i izaći samo na točkama tvoje rute.</div>
            {along.length ? along.map((m) => {
              const on = w.mids.some((x) => same(x, m))
              return (
                <button key={m.name} className={`pick${on ? ' on' : ''}`} aria-pressed={on}
                  onClick={() => set({ mids: on ? w.mids.filter((x) => !same(x, m)) : [...w.mids, m] })}>
                  <span className="dot" /><span className="grow"><b>{m.name}</b></span>
                </button>
              )
            }) : <div className="muted">Nema točaka uz put.</div>}
          </>
        )}

        {i === 2 && (
          <>
            <div className="step">Dani vožnje</div>
            <div className="chips">
              {DAYS.map((d, k) => {
                const on = w.days.includes(k)
                return (
                  <button key={d} className={`chip${on ? ' on' : ''}`} aria-pressed={on}
                    onClick={() => set({ days: on ? w.days.filter((x) => x !== k) : [...w.days, k].sort() })}>{d}</button>
                )
              })}
            </div>
            <label className="f">Polazak
              <input className="in" type="time" step={300} value={w.time} onChange={(e) => set({ time: e.target.value })} />
            </label>
            <div className="card">
              <div className="row">
                <span className="grow" style={{ fontWeight: 600 }}>Povratna vožnja</span>
                <button className={`sw${w.ret ? ' on' : ''}`} role="switch" aria-checked={w.ret} aria-label="Povratna vožnja" onClick={() => set({ ret: !w.ret })} />
              </div>
              {w.ret && (
                <label className="f">Polazak natrag
                  <input className="in" type="time" step={300} value={w.rtime} onChange={(e) => set({ rtime: e.target.value })} />
                </label>
              )}
            </div>
          </>
        )}

        {i === 3 && (
          <>
            <div className="step">Slobodna mjesta</div>
            <div className="stepper">
              <button aria-label="Manje mjesta" disabled={w.seats <= 1} onClick={() => set({ seats: w.seats - 1 })}>−</button>
              <b>{w.seats}</b>
              <button aria-label="Više mjesta" disabled={w.seats >= 4} onClick={() => set({ seats: w.seats + 1 })}>+</button>
            </div>
            <div className="step" style={{ marginTop: 6 }}>Cijena po putniku</div>
            <div className="stepper">
              <button aria-label="Niža cijena" onClick={() => changePrice(-50)}>−</button>
              <b>{eur(w.price)}</b>
              <button aria-label="Viša cijena" onClick={() => changePrice(50)}>+</button>
            </div>
            {!error && <div className="muted">Možeš naplatiti od 1,00 do 4,00 €. Putnik plaća gotovinom.</div>}
          </>
        )}

        {i === 4 && w.from && w.to && w.board && w.alight && (
          <div className="card" style={{ gap: 0 }}>
            <div className="sum"><span>Relacija</span><span>{w.from.name} → {w.to.name}</span></div>
            <div className="sum"><span>Ukrcaj</span><span>{w.board.name}</span></div>
            <div className="sum"><span>Iskrcaj</span><span>{w.alight.name}</span></div>
            {route.length > 2 && <div className="sum"><span>Usputno</span><span>{route.slice(1, -1).map((m) => m.name).join(', ')}</span></div>}
            <div className="sum"><span>Dani</span><span>{daysText(w.days)}</span></div>
            <div className="sum"><span>Polazak</span><span>{w.time}{w.ret ? ` · povratak ${w.rtime}` : ''}</span></div>
            <div className="sum"><span>Mjesta</span><span>{w.seats}</span></div>
            <div className="sum"><span>Cijena</span><span>{eur(w.price)} po putniku</span></div>
          </div>
        )}

        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <div className="foot">
        <button className="btn" disabled={busy} onClick={next}>{i === 4 ? (busy ? 'Objavljujem…' : 'Objavi rutu') : 'Dalje'}</button>
      </div>
    </main>
  )
}
