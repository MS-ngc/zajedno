import { useEffect, useState } from 'react'
import { routeStops, type Query, type Ride, type Stop } from './api'
import { eur, hm, rating, seatsText } from './format'
import { Icon } from './icons'

type Props = {
  ride: Ride
  query: Query
  onBack: () => void
  /** Send a request, or open the one already sent for this ride. */
  onRequest: () => void
  busy: boolean
  error: string
}

export function RideDetail({ ride: r, query, onBack, onRequest, busy, error }: Props) {
  const [stops, setStops] = useState<Stop[] | null>(null)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    routeStops(r.route_id).then(setStops, () => setMapError(true))
  }, [r.route_id])

  return (
    <main className="screen">
      <div className="appbar">
        <button className="ib" aria-label="Natrag" onClick={onBack}><Icon.back /></button>
        <h1>Detalji vožnje</h1>
      </div>
      <div className="body">
        {stops ? (
          <SchematicMap from={query.from} to={query.to} stops={stops} boardSeq={r.board_seq} alightSeq={r.alight_seq} />
        ) : (
          <div className="map mapwait" aria-hidden={!mapError}>
            {mapError && <span className="muted">Karta se ne može učitati.</span>}
          </div>
        )}

        <div className="card">
          <div className="row">
            <div className="av" aria-hidden="true">{r.owner_name[0]}</div>
            <div className="grow">
              <div className="name">{r.owner_name}</div>
              <div className="muted">{r.rating == null ? 'Nova osoba' : `★ ${rating(r.rating)} · ${r.rides} vožnji`}</div>
            </div>
          </div>
          <div className="muted">{r.car}</div>
        </div>

        <div className="card sumcard">
          <div className="sum">
            <span>Ukrcaj</span>
            <span>{r.board_stop}<br /><span className="muted light">{hm(r.board_min)} · hod {r.walk_board_m} m</span></span>
          </div>
          <div className="sum">
            <span>Iskrcaj</span>
            <span>{r.alight_stop}<br /><span className="muted light">hod do cilja {r.walk_alight_m} m</span></span>
          </div>
          <div className="sum">
            <span>Slobodno</span>
            <span>{seatsText(r.seats)}</span>
          </div>
          <div className="sum">
            <span>Cijena</span>
            <span>{eur(r.price_cents)}<br /><span className="muted light">gotovinom vozaču</span></span>
          </div>
        </div>
      </div>
      <div className="foot">
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn" disabled={busy} onClick={onRequest}>
          {r.request_status === 'accepted' ? 'Otvori potvrđenu vožnju'
            : r.request_status === 'pending' ? 'Otvori zahtjev'
              : busy ? 'Šaljem…' : 'Pošalji zahtjev'}
        </button>
      </div>
    </main>
  )
}

// Schematic map from the prototype (mapSvg): not to scale, no map tiles.
type Pt = { lat: number; lng: number }

function SchematicMap({ from, to, stops, boardSeq, alightSeq }: { from: Pt; to: Pt; stops: Stop[]; boardSeq: number; alightSeq: number }) {
  const b = stops.find((s) => s.seq === boardSeq)
  const a = stops.find((s) => s.seq === alightSeq)
  if (!a || !b) return null

  const W = 340, H = 170, P = 26
  const all = [from, to, ...stops]
  const lat0 = Math.min(...all.map((p) => p.lat)), lat1 = Math.max(...all.map((p) => p.lat))
  const lng0 = Math.min(...all.map((p) => p.lng)), lng1 = Math.max(...all.map((p) => p.lng))
  const c = Math.cos((45.8 * Math.PI) / 180)
  const dx = Math.max((lng1 - lng0) * c, 1e-4), dy = Math.max(lat1 - lat0, 1e-4)
  const k = Math.min((W - 2 * P) / dx, (H - 2 * P) / dy)
  const ox = (W - dx * k) / 2, oy = (H - dy * k) / 2
  const X = (p: Pt) => ox + (p.lng - lng0) * c * k
  const Y = (p: Pt) => H - oy - (p.lat - lat0) * k

  return (
    <div>
      <svg className="map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Shematski prikaz rute">
        <g stroke="var(--line)" strokeWidth="1">
          {[1, 2, 3, 4, 5].map((i) => <line key={`v${i}`} x1={(i * W) / 6} y1={0} x2={(i * W) / 6} y2={H} />)}
          {[1, 2, 3].map((i) => <line key={`h${i}`} x1={0} y1={(i * H) / 4} x2={W} y2={(i * H) / 4} />)}
        </g>
        <polyline points={stops.map((s) => `${X(s)},${Y(s)}`).join(' ')} fill="none" stroke="var(--btn)"
          strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <g stroke="var(--ink2)" strokeWidth="2.2" strokeDasharray="1 5" strokeLinecap="round">
          <line x1={X(from)} y1={Y(from)} x2={X(b)} y2={Y(b)} />
          <line x1={X(to)} y1={Y(to)} x2={X(a)} y2={Y(a)} />
        </g>
        <circle cx={X(from)} cy={Y(from)} r="7" fill="var(--surface)" stroke="var(--btn)" strokeWidth="3" />
        <rect x={X(to) - 7} y={Y(to) - 7} width="14" height="14" fill="var(--surface)" stroke="var(--btn)" strokeWidth="3" />
        <circle cx={X(b)} cy={Y(b)} r="7" fill="var(--signal)" stroke="var(--btn)" strokeWidth="3" />
        <rect x={X(a) - 6} y={Y(a) - 6} width="12" height="12" fill="var(--signal)" stroke="var(--btn)" strokeWidth="3" />
      </svg>
      <div className="muted maplegend">○ ti · ● ukrcaj · ■ iskrcaj · □ tvoj cilj (shematski prikaz)</div>
    </div>
  )
}
