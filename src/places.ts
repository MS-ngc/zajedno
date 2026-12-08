// Address search with Photon (OpenStreetMap). Photon allows search-as-you-type,
// the public Nominatim does not. The typed text is sent to photon.komoot.io.

export type Place = { name: string; lat: number; lng: number; hint?: string }

const PHOTON = 'https://photon.komoot.io/api/'
// Prefer Zagreb, only Croatia.
const BIAS = { lat: 45.81, lon: 15.98 }
const CROATIA_BBOX = '13.4,42.3,19.5,46.6'

type PhotonFeature = {
  properties: {
    name?: string
    street?: string
    housenumber?: string
    city?: string
    town?: string
    village?: string
    county?: string
    district?: string
    locality?: string
    countrycode?: string
  }
  geometry: { coordinates: [number, number] }
}

/** Photon GeoJSON to places: "Radnička cesta 80, Zagreb", Croatia only, no duplicates. */
export function parsePhoton(json: { features?: PhotonFeature[] }): Place[] {
  const out: Place[] = []
  for (const f of json.features ?? []) {
    const p = f.properties
    if (p.countrycode && p.countrycode !== 'HR') continue
    const title = p.street && p.housenumber ? `${p.street} ${p.housenumber}` : (p.name ?? p.street)
    if (!title) continue
    const place = p.city ?? p.town ?? p.village ?? p.county
    const name = place && place !== title ? `${title}, ${place}` : title
    if (out.some((x) => x.name === name)) continue
    const hint = p.street && p.housenumber && p.name ? p.name : (p.district ?? p.locality)
    const [lng, lat] = f.geometry.coordinates
    out.push({ name, lat, lng, ...(hint && hint !== title ? { hint } : {}) })
  }
  return out
}

export async function searchPlaces(text: string, signal?: AbortSignal): Promise<Place[]> {
  const url = `${PHOTON}?${new URLSearchParams({
    q: text, limit: '8', lat: String(BIAS.lat), lon: String(BIAS.lon), bbox: CROATIA_BBOX,
  })}`
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Photon ${res.status}`)
  return parsePhoton(await res.json()).slice(0, 5)
}

// The last 5 chosen places, kept on this device only.
const RECENT_KEY = 'zajedno.recentPlaces'

export function recentPlaces(): Place[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((p) => typeof p?.name === 'string' && Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) : []
  } catch {
    return []
  }
}

export function rememberPlace(p: Place) {
  const list = [p, ...recentPlaces().filter((x) => x.name !== p.name)].slice(0, 5)
  localStorage.setItem(RECENT_KEY, JSON.stringify(list))
}
