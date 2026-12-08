import { useEffect, useState, type ReactNode } from 'react'
import { AddressField } from './AddressField'
import {
  explainRoutes, markSeen, matchRoutes, myRequests, requestRide, testAddresses, UserError,
  type Explained, type Query, type Ride,
} from './api'
import { dateOptions, dateText, diffText, eur, hm, rating, seatsText } from './format'
import { Icon } from './icons'
import type { Place } from './places'
import { RequestScreen, MyRides, useMyRequests } from './Request'
import { RideDetail } from './RideDetail'

type Screen = 'search' | 'results' | 'none' | 'detail' | 'request'

export function Rides({ top }: { top: ReactNode }) {
  const [tests, setTests] = useState<Place[]>([])
  // From and to stay empty until an address is chosen; the first visit starts with two test addresses.
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [q, setQ] = useState<Omit<Query, 'from' | 'to'> & Partial<Query>>(() => ({ date: dateOptions()[1].value, time: '07:30', relaxed: false }))
  const [screen, setScreen] = useState<Screen>('search')
  const [rides, setRides] = useState<Ride[]>([])
  const [log, setLog] = useState<Explained[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Ride | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [cameFrom, setCameFrom] = useState<Screen>('search')
  const [sendError, setSendError] = useState('')
  const mine = useMyRequests(screen === 'search')

  useEffect(() => {
    testAddresses().then(
      (t) => {
        setTests(t)
        setFrom((f) => f ?? t[0] ?? null)
        setTo((d) => d ?? t.find((x) => x.name === 'Radnička cesta 80') ?? null)
      },
      () => setError('Testne adrese se ne mogu učitati. Provjeri vezu.'),
    )
  }, [])

  const edit = (patch: Partial<Query>) => setQ({ ...q, ...patch, relaxed: false })
  const done = q.from && q.to ? (q as Query) : null

  async function search(query: Query) {
    setBusy(true)
    setError('')
    try {
      const [r, e] = await Promise.all([matchRoutes(query), explainRoutes(query)])
      setQ(query)
      setRides(r)
      setLog(e)
      setScreen(r.length ? 'results' : 'none')
    } catch {
      setError('Pretraga nije uspjela. Pokušaj ponovno.')
    } finally {
      setBusy(false)
    }
  }

  function openRequest(id: string, from: Screen) {
    setRequestId(id)
    setCameFrom(from)
    setScreen('request')
  }

  // Send a request for the selected ride, or open the one already sent.
  async function onRequest(r: Ride, date: string) {
    setBusy(true)
    setSendError('')
    try {
      const id = r.request_status
        ? (await myRequests()).find((x) => x.route_id === r.route_id && x.ride_date === date)?.id
        : await requestRide(r, date)
      if (id) openRequest(id, 'detail')
    } catch (e) {
      setSendError(e instanceof UserError ? e.message : 'Zahtjev nije poslan. Pokušaj ponovno.')
    } finally {
      setBusy(false)
    }
  }

  if (screen === 'request' && requestId) {
    // Back to the results means a new search: the request changed what is shown.
    const back = () => (cameFrom !== 'search' && done ? search(done) : setScreen('search'))
    return <RequestScreen requestId={requestId} onBack={back} onSimilar={() => (done ? search(done) : setScreen('search'))} />
  }

  if (screen === 'detail' && selected && done) {
    return (
      <RideDetail ride={selected} query={done} onBack={() => setScreen('results')}
        onRequest={() => onRequest(selected, done.date)} busy={busy} error={sendError} />
    )
  }

  if (screen === 'search') {
    return (
      <main className="screen">
        {top}
        <div className="appbar"><h1>Kamo i kada?</h1></div>
        <div className="body">
          {mine.list && (
            <MyRides list={mine.list} onOpen={(r) => openRequest(r.id, 'search')}
              onSeen={(r) => markSeen(r.id).then(mine.reload, () => {})} />
          )}
          <AddressField label="Odakle" value={from} onChange={setFrom} testPlaces={tests.filter((t) => t !== to)} />
          <AddressField label="Kamo" value={to} onChange={setTo} testPlaces={tests.filter((t) => t !== from)} />
          <p className="attr">Adrese: © OpenStreetMap</p>
          <div className="two">
            <label className="f">Datum
              <select className="in" value={q.date} onChange={(e) => edit({ date: e.target.value })}>
                {dateOptions().map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </label>
            <label className="f">Vrijeme polaska
              <input className="in" type="time" step={300} value={q.time} onChange={(e) => edit({ time: e.target.value })} />
            </label>
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="foot">
          {(!from || !to) && <p className="muted">Odaberi adresu s popisa za Odakle i Kamo.</p>}
          <button className="btn" disabled={busy || !q.time || !from || !to} onClick={() => from && to && search({ ...q, from, to, relaxed: false })}>
            {busy ? 'Tražim…' : 'Pronađi vožnju'}
          </button>
        </div>
      </main>
    )
  }

  const back = (
    <button className="ib" aria-label="Natrag" onClick={() => setScreen('search')}><Icon.back /></button>
  )

  if (screen === 'none') {
    return (
      <main className="screen">
        <div className="appbar">{back}<h1>Vožnje</h1></div>
        <div className="empty">
          <div className="ico"><Icon.search /></div>
          <h2>Nema poklapanja</h2>
          <p>
            {q.relaxed
              ? `Ni uz širu pretragu nema vožnje za ${dateText(q.date)} u ${q.time}.`
              : `Za ${dateText(q.date)} u ${q.time} nema vožnje na tvojoj relaciji.`}
          </p>
          {!q.relaxed && (
            <button className="btn sec" disabled={busy} onClick={() => done && search({ ...done, relaxed: true })}>
              Proširi pretragu (±30 min, 1 km)
            </button>
          )}
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="body grow0"><Why log={log} relaxed={q.relaxed} /></div>
      </main>
    )
  }

  return (
    <main className="screen">
      <div className="appbar">
        {back}
        <h1>Vožnje za {dateText(q.date)} · {q.time}<span className="sub">{q.from?.name} → {q.to?.name}</span></h1>
      </div>
      <div className="body">
        {q.relaxed && <div className="muted">Proširena pretraga: do 1 km hoda i ±30 min.</div>}
        {rides.map((r, i) => <RideCard key={r.route_id} ride={r} best={i === 0} onOpen={() => { setSelected(r); setSendError(''); setScreen('detail') }} />)}
        <Why log={log} relaxed={q.relaxed} />
      </div>
    </main>
  )
}

function RideCard({ ride: r, best, onOpen }: { ride: Ride; best: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="card" onClick={onOpen}>
      {(best || r.request_status) && (
        <div className="row">
          {best && <span className="pill">Najbolje poklapanje</span>}
          {r.request_status && (
            <span className={r.request_status === 'accepted' ? 'reqtag ok' : 'reqtag'}>
              {r.request_status === 'accepted' ? 'Potvrđeno' : 'Zahtjev poslan'}
            </span>
          )}
        </div>
      )}
      <div className="row">
        <div className="av" aria-hidden="true">{r.owner_name[0]}</div>
        <div className="grow">
          <div className="name">{r.owner_name}</div>
          <div className="muted">{r.rating == null ? 'Nova osoba' : `★ ${rating(r.rating)} · ${r.rides} vožnji`}</div>
        </div>
        <div className="price">{eur(r.price_cents)}<small>po osobi</small></div>
      </div>
      <div className="meta">
        <div><Icon.walk /><span>Hodaš {r.walk_board_m} m do točke ukrcaja</span></div>
        <div><Icon.clock /><span>Planirani polazak {hm(r.board_min)} · {diffText(r.diff_min)}</span></div>
        <div><Icon.seat /><span>{seatsText(r.seats)}</span></div>
      </div>
    </button>
  )
}

// Tester view from the prototype: why each ride is or is not shown.
function Why({ log, relaxed }: { log: Explained[]; relaxed: boolean }) {
  if (!log.length) return null
  return (
    <details className="why">
      <summary>Zašto se vožnja prikazuje ili ne</summary>
      <p className="muted">
        Zadnja pretraga, 500 m hoda i ±15 min{relaxed ? ' (proširena: 1 km, ±30 min)' : ''}.
      </p>
      <table className="logt">
        <tbody>
          {log.map((x) => (
            <tr key={x.route_id}>
              <td>{x.owner_name}</td>
              <td>{x.shown ? <span className="y">Prikazana</span> : x.reasons.join('; ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
