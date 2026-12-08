// Slice 3b: turning a Photon answer into address suggestions (saved samples, no network).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePhoton } from '../src/places'

const sample = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `photon-${name}.json`), 'utf8'))

describe('Photon suggestions', () => {
  it('a house number gives "Street number, City" once, with the place name as a hint', () => {
    const places = parsePhoton(sample('radnicka'))
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ name: 'Radnička cesta 80, Zagreb', hint: 'Ministarstvo zaštite okoliša i zelene tranzicije' })
    expect(places[0].lat).toBeCloseTo(45.8008, 3)
    expect(places[0].lng).toBeCloseTo(16.0071, 3)
  })

  it('street segments with the same name are one suggestion, with the district as a hint', () => {
    expect(parsePhoton(sample('ozaljska'))).toEqual([
      expect.objectContaining({ name: 'Ozaljska ulica, Zagreb', hint: 'Trešnjevka - sjever' }),
    ])
  })

  it('skips places outside Croatia and features without a name', () => {
    const f = (props: object) => ({ properties: props, geometry: { coordinates: [15, 45] } })
    expect(parsePhoton({ features: [f({ name: 'Ljubljana', countrycode: 'SI' }), f({ countrycode: 'HR' })] })).toEqual([])
    expect(parsePhoton({})).toEqual([])
  })
})
