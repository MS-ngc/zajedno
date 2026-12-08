import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Place } from './places'

type Props = {
  from: Place
  to: Place
  /** The route's points in driving order (boarding, stops, alighting). */
  route: Place[]
}

// OpenStreetMap tiles; attribution is required by the tile usage policy.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

/** Map with the driver's start (circle), destination (square) and the route through the chosen points. */
export function RouteMap({ from, to, route }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!el.current) return
    const m = L.map(el.current, { zoomControl: true, attributionControl: true })
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m)
    map.current = m
    layer.current = L.layerGroup().addTo(m)
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current
    const g = layer.current
    if (!m || !g) return
    g.clearLayers()
    const css = getComputedStyle(document.documentElement)
    const btn = css.getPropertyValue('--btn').trim() || '#12456B'
    const signal = css.getPropertyValue('--signal').trim() || '#F6B01E'
    const ll = (p: Place) => L.latLng(p.lat, p.lng)

    if (route.length >= 2) L.polyline(route.map(ll), { color: btn, weight: 5, opacity: 0.9 }).addTo(g)
    route.forEach((p, i) =>
      L.circleMarker(ll(p), { radius: i === 0 || i === route.length - 1 ? 8 : 6, color: btn, weight: 3, fillColor: signal, fillOpacity: 1 })
        .bindTooltip(p.name)
        .addTo(g),
    )
    L.circleMarker(ll(from), { radius: 7, color: btn, weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('Polazište').addTo(g)
    const sq = 0.00012
    L.rectangle([[to.lat - sq, to.lng - sq * 1.4], [to.lat + sq, to.lng + sq * 1.4]], { color: btn, weight: 3, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip('Cilj')
      .addTo(g)
    m.fitBounds(L.latLngBounds([from, to, ...route].map(ll)), { padding: [24, 24], maxZoom: 16 })
  }, [from, to, route])

  return <div ref={el} className="lmap" role="img" aria-label="Karta rute" />
}
