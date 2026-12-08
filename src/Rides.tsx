import { useEffect, useState } from 'react'
import {
  explainRoutes, listAddresses, matchRoutes,
  type Address, type Explained, type Profile, type Query, type Ride,
} from './api'
import { dateOptions, dateText, diffText, eur, hm, rating, seatsText } from './format'
import { Icon, Logo } from './icons'
import { RideDetail } from './RideDetail'

type Screen = 'search' | 'results' | 'none' | 'detail'

export function Rides({ profile, onOpenProfile }: { profile: Profile; onOpenProfile: () => void }) {
  const [addresses, setAddresses] = useState<Address[]>([])
  const [q, setQ] = useState<Query>(() => ({ from: 'o1', to: 'd1', date: dateOptions()[1].value, time: '07:30', relaxed: false }))
  const [screen, setScreen] = useState<Screen>('search')
  const [rides, setRides] = useState<Ride[]>([])
  const [log, setLog] = useState<Explained[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Ride | null>(null)

  useEffect(() => {
    listAddresses().then(setAddresses, () => setError('Adrese se ne mogu učitati. Provjeri vezu.'))
  }, [])

  const name = (key: string) => addresses.find((a) => a.key === key)?.name ?? key
  const edit = (patch: Partial<Query>) => setQ({ ...q, ...patch, relaxed: false })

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

  if (screen === 'detail' && selected) {
    return <RideDetail ride={selected} query={q} onBack={() => setScreen('results')} />
  }

  if (screen === 'search') {
    return (
      <main className="screen">
        <div className="brandbar"><Logo />Zajedno<button className="avbtn" aria-label="Tvoj profil" onClick={onOpenProfile}>{profile.display_name[0]}</button></div>
        <div className="appbar"><h1>Kamo i kada?</h1></div>
        <div className="body">
          <label className="f">Odakle
            <select className="in" value={q.from} onChange={(e) => edit({ from: e.target.value })}>
              {addresses.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
            </select>
          </label>
          <label className="f">Kamo
            <select className="in" value={q.to} onChange={(e) => edit({ to: e.target.value })}>
              {addresses.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
            </select>
          </label>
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
          <button className="btn" disabled={busy || !q.time} onClick={() => search({ ...q, relaxed: false })}>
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
            <button className="btn sec" disabled={busy} onClick={() => search({ ...q, relaxed: true })}>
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
        <h1>Vožnje za {dateText(q.date)} · {q.time}<span className="sub">{name(q.from)} → {name(q.to)}</span></h1>
      </div>
      <div className="body">
        {q.relaxed && <div className="muted">Proširena pretraga: do 1 km hoda i ±30 min.</div>}
        {rides.map((r, i) => <RideCard key={r.route_id} ride={r} best={i === 0} onOpen={() => { setSelected(r); setScreen('detail') }} />)}
        <Why log={log} relaxed={q.relaxed} />
      </div>
    </main>
  )
}

function RideCard({ ride: r, best, onOpen }: { ride: Ride; best: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="card" onClick={onOpen}>
      {best && <span className="pill">Najbolje poklapanje</span>}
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
