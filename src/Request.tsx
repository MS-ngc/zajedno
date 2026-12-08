import { useCallback, useEffect, useState } from 'react'
import {
  cancelRequest, markSeen, myRequests, simDriverDecide, simRideStep, UserError,
  type MyRequest, type RidePhase,
} from './api'
import { dateText, eur, hm } from './format'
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
  completed: 'vožnja je završena',
}
const outcome = (r: MyRequest) =>
  r.status === 'completed' && r.rode === false ? 'vozač je zabilježio da nisi došao' : OUTCOME[r.status]

// The six steps of a confirmed ride (prototype pConfirm).
const STEPS = ['Potvrđeno', 'Vozač je na putu', 'Vozač stiže', 'Vozač je na točki ukrcaja', 'Vožnja u tijeku', 'Stigli ste']
const STEP: Record<RidePhase, number> = { confirmed: 0, on_way: 1, near: 2, at_stop: 3, riding: 4, arrived: 5, no_show: 5 }
const TAG: Record<RidePhase, string> = {
  confirmed: 'Potvrđeno', on_way: 'Vozač je na putu', near: 'Vozač stiže', at_stop: 'Vozač te čeka',
  riding: 'U vožnji', arrived: 'Stigli ste', no_show: 'Završeno',
}
const minutesLeft = (eta: string | null, now: number) => (eta ? Math.max(1, Math.ceil((Date.parse(eta) - now) / 60_000)) : 0)

/** The big line for a phase: "Stiže oko 7:48 (za 6 min)", "Čeka te: Ozaljska 38" ... */
function phaseLine(r: MyRequest, now: number) {
  const left = minutesLeft(r.eta, now)
  const at = r.eta ? new Date(r.eta) : null
  switch (r.phase) {
    case 'on_way': return `Stiže oko ${at ? hm(at.getHours() * 60 + at.getMinutes()) : ''} (za ${left} min)`
    case 'near': return `Stiže za ${left} min`
    case 'at_stop': return `Čeka te: ${r.board_stop}`
    case 'riding': return `Iskrcaj: ${r.alight_stop}`
    case 'arrived': return 'Hvala na zajedničkoj vožnji'
    case 'no_show': return 'Vozač je zabilježio da nisi došao.'
    default: return 'Vozač još nije krenuo'
  }
}

type ListProps = { list: MyRequest[]; onOpen: (r: MyRequest) => void; onSeen: (r: MyRequest) => void }

/** "Moje vožnje" on the search screen: answers not yet seen, then waiting and confirmed rides. */
export function MyRides({ list, onOpen, onSeen }: ListProps) {
  const news = list.filter((r) => !r.seen && outcome(r))
  const rides = list.filter((r) => r.status === 'pending' || r.status === 'accepted')
  if (!news.length && !rides.length) return null
  return (
    <>
      {news.map((r) => (
        <div key={`n${r.id}`} className="card notice" role="status">
          <span>
            <b>{dateText(r.ride_date)}, {r.owner_name}:</b> {outcome(r)}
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
              {r.status === 'accepted' ? TAG[r.phase ?? 'confirmed'] : 'Čeka odgovor'}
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
  const found = list?.find((x) => x.id === requestId)
  // An answer I have seen leaves my list; keep showing it here until I go back.
  const [kept, setKept] = useState<MyRequest>()
  useEffect(() => { if (found) setKept(found) }, [found])
  const r = found ?? (kept && kept.status !== 'pending' && kept.status !== 'accepted' ? kept : undefined)

  // Countdown; when time is up, ask the database, which stores the expiry.
  const expires = r ? Date.parse(r.expires_at) : 0
  useEffect(() => {
    if (r?.status !== 'pending' && r?.status !== 'accepted') return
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

  if (r.status === 'accepted' || r.status === 'completed') {
    const phase = r.phase ?? 'confirmed'
    const st = STEP[phase]
    const started = phase !== 'confirmed'
    const over = r.status === 'completed'
    return (
      <main className="screen">
        {bar(over ? 'Vožnja završena' : 'Vožnja potvrđena')}
        <div className="body">
          <div className="card">
            <div className="muted">
              {phase === 'no_show' ? 'Vožnja je završena' : STEPS[st]}
              {started && !over && ' · uživo od vozača'}
            </div>
            <div className="big">{phaseLine(r, now)}</div>
            <div className="bar"><i style={{ width: `${((st + 1) / STEPS.length) * 100}%` }} /></div>
          </div>
          <div className="card">
            <div className="row">
              <div className="av" aria-hidden="true">{r.owner_name[0]}</div>
              <div className="grow">
                <div className="name">{r.owner_name}</div>
                <div className="muted">{r.car} · {r.plate}</div>
              </div>
            </div>
          </div>
          <div className="card sumcard">
            <div className="sum"><span>Točka ukrcaja</span><span>{r.board_stop}</span></div>
            <div className="sum"><span>Planirani polazak</span><span>{dateText(r.ride_date)} u {hm(r.board_min)}</span></div>
            <div className="sum"><span>Iskrcaj</span><span>{r.alight_stop}</span></div>
            <div className="sum"><span>Plaćaš</span><span>{eur(r.price_cents)} gotovinom</span></div>
          </div>
          <div className="tl" aria-label="Tijek vožnje">
            {STEPS.map((s, i) => <div key={s} className={i < st ? 'done' : i === st ? 'done now' : ''}>{s}</div>)}
          </div>
          {errorLine}
          {r.simulated && !over && (
            <div className="testpanel">
              <h2>Testna ploča: Simuliraj vožnju</h2>
              <p>Izmišljeni vozač vozi ovu vožnju, i kad nije danas. Mijenja stvarne podatke u bazi.</p>
              <div className="pb">
                {!started ? (
                  <button className="p" disabled={busy} onClick={() => act(() => simRideStep(r.id, 'start'))}>Vozač pritišće Kreni</button>
                ) : (
                  <>
                    <button className="p" disabled={busy} onClick={() => act(() => simRideStep(r.id, 'next'))}>Dalje u vremenu</button>
                    <button disabled={busy} onClick={() => act(() => simRideStep(r.id, 'finish'))}>Vozač završava vožnju</button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="foot">
          {over ? (
            <button className="btn" onClick={onBack}>Natrag na pretragu</button>
          ) : st < 3 ? (
            <>
              {sure && <p className="muted">Mjesto se oslobađa za druge putnike.</p>}
              <button className="btn sec" disabled={busy} onClick={() => (sure ? act(() => cancelRequest(r.id)) : setSure(true))}>
                {sure ? 'Da, otkaži vožnju' : 'Otkaži vožnju'}
              </button>
            </>
          ) : null}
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
