import { useCallback, useEffect, useState } from 'react'
import {
  arriveAtStop, departStop, finishRide, rideView, startRide, UserError,
  type RidePassenger, type RideStop, type RideView,
} from './api'
import { eur, hm, rating } from './format'
import { Icon } from './icons'

type Props = { routeId: string; date: string; onBack: () => void }

const message = (e: unknown) => (e instanceof UserError ? e.message : 'Nešto nije uspjelo. Pokušaj ponovno.')

// Directions in Google Maps to one stop; opened only when the driver taps the button.
const navUrl = (s: RideStop) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=driving`

/** Današnja vožnja (prototype dRide, dEnd, dFin): Kreni, the stops with passengers, Završi vožnju. */
export function DriverRide({ routeId, date, onBack }: Props) {
  const [v, setV] = useState<RideView | null>(null)
  const [screen, setScreen] = useState<'ride' | 'end' | 'fin'>('ride')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [noShow, setNoShow] = useState<string[]>([])

  const load = useCallback(
    () => rideView(routeId, date).then((x) => { setV(x); setError('') }, (e) => setError(message(e))),
    [routeId, date],
  )
  useEffect(() => { load() }, [load])

  // Passengers may cancel before the driver reaches them: keep the list fresh.
  useEffect(() => {
    if (screen !== 'ride') return
    const t = setInterval(load, 10_000)
    return () => clearInterval(t)
  }, [screen, load])

  async function act(f: () => Promise<void>, then?: () => void) {
    setBusy(true)
    setError('')
    try {
      await f()
      await load()
      then?.()
    } catch (e) {
      setError(message(e))
      load()
    } finally {
      setBusy(false)
    }
  }

  const first = v?.stops[0]?.name
  const last = v?.stops[v.stops.length - 1]?.name
  const bar = (title: string, back: () => void, sub?: string) => (
    <div className="appbar">
      <button className="ib" aria-label="Natrag" onClick={back}><Icon.back /></button>
      <h1>{title}{sub && <span className="sub">{sub}</span>}</h1>
    </div>
  )

  if (!v) {
    return (
      <main className="screen">
        {bar('Današnja vožnja', onBack)}
        <div className="empty">{error ? <p className="err" role="alert">{error}</p> : <p className="muted">Učitavam…</p>}</div>
      </main>
    )
  }

  const run = v.run
  const riding = v.passengers.filter((p) => p.status === 'accepted')

  if (screen === 'fin' || run?.finished_at) {
    const done = v.passengers.filter((p) => p.status === 'completed')
    const n = done.filter((p) => p.rode).length
    return (
      <main className="screen">
        <div className="appbar"><h1>Vožnja završena</h1></div>
        <div className="empty">
          <div className="ico"><Icon.ok /></div>
          <h2>Vožnja je završena</h2>
          <p>
            {n} od {done.length} {done.length === 1 ? 'putnika se vozio.' : 'putnika se vozilo.'}
            {n < done.length && ' Neodazivanje je zabilježeno.'}
          </p>
        </div>
        <div className="foot"><button className="btn" onClick={onBack}>Moje rute</button></div>
      </main>
    )
  }

  if (screen === 'end') {
    const n = riding.filter((p) => !noShow.includes(p.id)).length
    return (
      <main className="screen">
        {bar('Završi vožnju', () => setScreen('ride'), 'Tko se vozio?')}
        <div className="body">
          <div className="muted">Svi su označeni kao da su se vozili. Isključi samo one koji nisu došli.</div>
          {riding.map((p) => {
            const on = !noShow.includes(p.id)
            return (
              <div key={p.id} className="card">
                <div className="row">
                  <div className="av" aria-hidden="true">{p.name[0]}</div>
                  <div className="grow">
                    <div className="name">{p.name}</div>
                    <div className="muted">{p.board_stop} · {hm(p.board_min)}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="muted" style={{ marginBottom: 4 }}>{on ? 'Vozio se' : <span className="err">Nije došao</span>}</div>
                    <button className={`sw${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={`${p.name} se vozio`}
                      onClick={() => setNoShow(on ? [...noShow, p.id] : noShow.filter((x) => x !== p.id))} />
                  </div>
                </div>
              </div>
            )
          })}
          <div className="card sumcard">
            <div className="sum"><span>Putnika u vožnji</span><span>{n} od {riding.length}</span></div>
            <div className="sum"><span>Gotovinom od putnika</span><span>{eur(n * v.price_cents)}</span></div>
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="foot">
          <button className="btn" disabled={busy}
            onClick={() => act(() => finishRide(v.route_id, v.ride_date, noShow), () => setScreen('fin'))}>
            Završi vožnju
          </button>
        </div>
      </main>
    )
  }

  // Where the ride stands: not started, at a stop, or driving to the next stop with passengers.
  const atStop = run && run.at_seq != null && !run.departed ? v.stops.find((s) => s.seq === run.at_seq) : undefined
  const next = v.stops.find((s) => s.boarding > 0 && s.seq > (run?.at_seq ?? -1))
  const navTo = next ?? v.stops[v.stops.length - 1]
  const [state, line] = !run
    ? ['Još nisi krenuo', 'Putnici čekaju na točkama']
    : atStop
      ? ['Na točki', atStop.name]
      : next
        ? ['Vožnja u tijeku', `Sljedeća točka: ${next.name}`]
        : ['Vožnja u tijeku', 'Svi putnici su u autu']

  return (
    <main className="screen">
      {bar('Današnja vožnja', onBack, `${first} → ${last} · ${hm(v.dep_min)}`)}
      <div className="body">
        <div className="card">
          <div className="muted">{state}</div>
          <div className="big">{line}</div>
        </div>
        <div className="sect">Putnici po redu ukrcaja</div>
        {v.passengers.map((p) => <PassengerRow key={p.id} p={p} here={atStop?.seq === p.board_seq && p.status === 'accepted'} />)}
        {!v.passengers.length && <p className="muted">Nema putnika.</p>}
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <div className="foot">
        {!run ? (
          <button className="btn" disabled={busy} onClick={() => act(() => startRide(v.route_id, v.ride_date))}>Kreni</button>
        ) : atStop ? (
          <button className="btn" disabled={busy} onClick={() => act(() => departStop(v.route_id, v.ride_date))}>Krećem dalje</button>
        ) : next ? (
          <button className="btn" disabled={busy} onClick={() => act(() => arriveAtStop(v.route_id, v.ride_date, next.seq))}>
            Na točki: {next.name}
          </button>
        ) : (
          <button className="btn" disabled={busy} onClick={() => { setNoShow([]); setScreen('end') }}>Završi vožnju</button>
        )}
        {run && (atStop || next) && (
          <button className="linkbtn" disabled={busy} onClick={() => { setNoShow([]); setScreen('end') }}>Završi vožnju sada</button>
        )}
        {navTo && (
          <a className="btn sec navbtn" href={navUrl(navTo)} target="_blank" rel="noopener noreferrer">Otvori navigaciju</a>
        )}
      </div>
    </main>
  )
}

function PassengerRow({ p, here }: { p: RidePassenger; here: boolean }) {
  return (
    <div className="card">
      <div className="row">
        <div className="av" aria-hidden="true">{p.name[0]}</div>
        <div className="grow">
          <div className="name">{p.name}</div>
          <div className="muted">
            {p.board_stop} → {p.alight_stop}
            {p.rating != null && ` · ★ ${rating(p.rating)}`}
          </div>
        </div>
        {p.status === 'cancelled'
          ? <span className="muted">Otkazano</span>
          : <div className="price" style={{ fontSize: 16 }}>{hm(p.board_min)}</div>}
      </div>
      {here && <div className="ok" style={{ fontWeight: 600 }}>Ulazi ovdje</div>}
    </div>
  )
}
