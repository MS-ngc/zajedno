// Slice 3a: date choices on the search screen (SPEC-slice-3.md).
import { describe, expect, it } from 'vitest'
import { dateOptions, dateText } from '../src/format'

describe('dates on the search screen', () => {
  it('formats a date as weekday, day and month', () => {
    expect(dateText('2027-01-04')).toBe('Pon 4. 1.')
    expect(dateText('2026-12-10')).toBe('Čet 10. 12.')
  })

  it('offers today and the next 13 days, across the end of the year', () => {
    const opts = dateOptions(new Date(2026, 11, 30, 23, 30))
    expect(opts).toHaveLength(14)
    expect(opts[0]).toEqual({ value: '2026-12-30', label: 'Danas, Sri 30. 12.' })
    expect(opts[1]).toEqual({ value: '2026-12-31', label: 'Sutra, Čet 31. 12.' })
    expect(opts[2]).toEqual({ value: '2027-01-01', label: 'Pet 1. 1.' })
    expect(opts[13].value).toBe('2027-01-12')
  })
})
