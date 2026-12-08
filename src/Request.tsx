import { useCallback, useEffect, useState } from 'react'
import {
  cancelRequest, markSeen, myRequests, simDriverDecide, UserError,
  type MyRequest,
} from './api'
import { dateText, eur, hm, rating } from './format'
import { Icon } from './icons'

const ANSWER_MS = 15 * 60_000 // the driver answers within 15 minutes (request_settings in the database)
const POLL_MS = 10_000

const message = (e: unknown) => (e instanceof UserError ? e.message : 'Nema veze s poslužiteljem. Pokušaj ponovno.')

/** Reloads my requests every 10 seconds and when the app comes back to the foreground. */
export function useMyRequests(enabled = true) {
  const [list, setList] = useState<MyRequest[] | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    try {
      setList(await myRequests())
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }, [])
  useEffect(() => {
    if (!enabled) return
    reload()
    const t = setInterval(reload, POLL_MS)
    const onShow = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [enabled, reload])
  return { list, error, reload }
}

const OUTCOME: Partial<Record<MyRequest['status'], string>> = {
  accepted: 'zahtjev prihvaćen',
  declined: 'zahtjev odbijen',
  expired: 'vozač nije odgovorio',
  driver_cancelled: 'vozač je otkazao vožnju',
}

type ListProps = { list: MyRequest[]; onOpen: (r: MyRequest) => void; onSeen: (r: MyRequest) => void }

/** "Moje vožnje" on the search screen: answers not yet seen, then waiting and confirmed rides. */
export function MyRides({ list, onOpen, onSeen }: ListProps) {
  const news = list.filter((r) => !r.seen && OUTCOME[r.status])
  const rides = list.filter((r) => r.status === 'pending' || r.status === 'accepted')
  if (!news.length && !rides.length) return null
  return (
    <>
      {news.map((r) => (
        <div key={`n${r.id}`} className="card notice" role="status">
          <span>
            <b>{dateText(r.ride_date)}, {r.owner_name}:</b> {OUTCOME[r.status]}
          </span>
          <button className="linkbtn" onClick={() => onSeen(r)}>U redu</button>
        </div>
      ))}
      {rides.length > 0 && <div className="sect">Moje vožnje</div>}
      {rides.map((r) => (
        <button key={r.id} type="button" className="card" onClick={() => onOpen(r)}>
          <div className="row">
            <div className="av" aria-hidden="true">{r.owner_name[0]}</div>
            <div className="grow">
              <div className="name">{dateText(r.ride_date)} · {hm(r.board_min)}</div>
              <div className="muted">{r.owner_name} · ukrcaj {r.board_stop}</div>
            </div>
            <span className={r.status === 'accepted' ? 'reqtag ok' : 'reqtag'}>
              {r.status === 'accepted' ? 'Potvrđeno' : 'Čeka odgovor'}
            </span>
          </div>
        </button>
      ))}
    </>
  )
}

type Props = {
  requestId: string
  onBack: () => void
  /** Search again for the same route and date; the declined ride is no longer offered. */
  onSimilar: () => void
}

/** One request: waiting for the driver, confirmed, or the driver could not take it. */
export function RequestScreen({ requestId, onBack, onSimilar }: Props) {
  const { list, error: loadError, reload } = useMyRequests()
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState(false)
  const r = list?.find((x) => x.id === requestId)

  // Countdown; when time is up, ask the database, which stores the expiry.
  const expires = r ? Date.parse(r.expires_at) : 0
  useEffect(() => {
    if (r?.status !== 'pending') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [r?.status])
  useEffect(() => {
    if (r?.status === 'pending' && now >= expires) reload()
  }, [r?.status, now, expires, reload])

  // Seeing this screen is seeing the answer.
  useEffect(() => {
    if (r && !r.seen && r.status !== 'pending') markSeen(r.id).catch(() => {})
  }, [r])

  async function act(f: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await f()
      await reload()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      setSure(false)
    }
  }

  const bar = (title: string) => (
    <div className="appbar">
      <button className="ib" aria-label="Natrag" onClick={onBack}><Icon.back /></button>
      <h1>{title}</h1>
    </div>
  )

  if (!list) {
    return (
      <main className="screen">
        {bar('Zahtjev')}
        <div className="empty">{loadError ? <p className="err" role="alert">{loadError}</p> : <p className="muted">Učitavam…</p>}</div>
      </main>
    )
  }

  // Cancelled by me, or gone from the list: back to the search.
  if (!r) {
    return (
      <main className="screen">
        {bar('Zahtjev')}
        <div className="empty">
          <h2>Zahtjev je otkazan</h2>
          <p>Možeš potražiti drugu vožnju.</p>
        </div>
        <div className="foot"><button className="btn" onClick={onBack}>Natrag na pretragu</button></div>
      </main>
    )
  }

  const errorLine = (error || loadError) && <p className="err" role="alert">{error || loadError}</p>

  if (r.status === 'pending') {
    const left = Math.max(0, expires - now)
    return (
      <main className="screen">
        {bar('Zahtjev poslan')}
        <div className="empty">
          <div className="ico"><Icon.wait /></div>
          <h2>Čekamo odgovor</h2>
          <p>{r.owner_name} odgovara u roku od 15 minuta.</p>
          <p className="muted">{dateText(r.ride_date)} u {hm(r.board_min)} · {r.board_stop}</p>
          <div className="bar" style={{ width: '100%', marginTop: 8 }}>
            <i style={{ width: `${Math.min(100, (left / ANSWER_MS) * 100)}%` }} />
          </div>
          <p className="muted">Još {Math.ceil(left / 60_000)} min</p>
          {errorLine}
        </div>
        {r.simulated && (
          <div className="body grow0">
            <div className="testpanel">
              <h2>Testna ploča: Simuliraj vozača</h2>
              <p>Mijenja stvarne podatke u bazi.</p>
              <div className="pb">
                <button className="p" disabled={busy} onClick={() => act(() => simDriverDecide(r.id, 'accept'))}>Vozač prihvaća</button>
                <button disabled={busy} onClick={() => act(() => simDriverDecide(r.id, 'decline'))}>Vozač odbija</button>
                <button disabled={busy} onClick={() => act(() => simDriverDecide(r.id, 'expire'))}>Istek 15 min</button>
              </div>
            </div>
          </div>
        )}
        <div className="foot">
          <button className="btn sec" disabled={busy} onClick={() => act(() => cancelRequest(r.id))}>Otkaži zahtjev</button>
        </div>
      </main>
    )
  }

  if (r.status === 'accepted') {
    return (
      <main className="screen">
        {bar('Vožnja potvrđena')}
        <div className="body">
          <div className="card">
            <div className="muted">Potvrđeno</div>
            <div className="big">{dateText(r.ride_date)} u {hm(r.board_min)}</div>
          </div>
          <div className="card">
            <div className="row">
              <div className="av" aria-hidden="true">{r.owner_name[0]}</div>
              <div className="grow">
                <div className="name">{r.owner_name}</div>
                <div className="muted">{r.rating == null ? 'Nova osoba' : `★ ${rating(r.rating)} · ${r.rides} vožnji`}</div>
              </div>
            </div>
            <div className="muted">{r.car} · {r.plate}</div>
          </div>
          <div className="card sumcard">
            <div className="sum"><span>Točka ukrcaja</span><span>{r.board_stop}</span></div>
            <div className="sum"><span>Planirani polazak</span><span>{hm(r.board_min)}</span></div>
            <div className="sum"><span>Iskrcaj</span><span>{r.alight_stop}</span></div>
            <div className="sum"><span>Plaćaš</span><span>{eur(r.price_cents)} gotovinom</span></div>
          </div>
          {errorLine}
        </div>
        <div className="foot">
          {sure && <p className="muted">Mjesto se oslobađa za druge putnike.</p>}
          <button className="btn sec" disabled={busy} onClick={() => (sure ? act(() => cancelRequest(r.id)) : setSure(true))}>
            {sure ? 'Da, otkaži vožnju' : 'Otkaži vožnju'}
          </button>
        </div>
      </main>
    )
  }

  const title =
    r.status === 'expired' ? 'Vozač nije odgovorio'
      : r.status === 'driver_cancelled' ? 'Vozač je otkazao vožnju za taj dan'
        : 'Vozač ne može primiti zahtjev'
  return (
    <main className="screen">
      {bar('Vožnja')}
      <div className="empty">
        <div className="ico"><Icon.x /></div>
        <h2>{title}</h2>
        <p>{dateText(r.ride_date)} u {hm(r.board_min)} · {r.owner_name}. Pogledaj slične vožnje.</p>
      </div>
      <div className="foot"><button className="btn" onClick={onSimilar}>Slične vožnje</button></div>
    </main>
  )
}
