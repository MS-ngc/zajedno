export const DAYS = ['Pon', 'Uto', 'Sri', 'Čet', 'Pet', 'Sub', 'Ned']
export const DAYS_FULL = ['Ponedjeljak', 'Utorak', 'Srijeda', 'Četvrtak', 'Petak', 'Subota', 'Nedjelja']

export const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
export const eur = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`
export const rating = (n: number) => Number(n).toFixed(1).replace('.', ',')
export const seatsText = (n: number) =>
  n === 1 ? '1 slobodno mjesto' : n >= 2 && n <= 4 ? `${n} slobodna mjesta` : `${n} slobodnih mjesta`
export const diffText = (d: number) =>
  d === 0 ? 'točno u tvoje vrijeme' : `${Math.abs(d)} min ${d < 0 ? 'prije' : 'poslije'} tvog vremena`

// Dates are local calendar dates as 'YYYY-MM-DD' (the device's time zone, Zagreb).
export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** "Pon 4. 1." */
export const dateText = (iso: string) => {
  const d = parse(iso)
  return `${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()}. ${d.getMonth() + 1}.`
}

/** Today and the next 13 days: "Danas", "Sutra", then "Sri 10. 12.". */
export function dateOptions(today = new Date()): { value: string; label: string }[] {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    const value = isoDate(d)
    return { value, label: i === 0 ? `Danas, ${dateText(value)}` : i === 1 ? `Sutra, ${dateText(value)}` : dateText(value) }
  })
}

/** "Pon–Pet", "Svaki dan" or "Pon, Sri". 0 = Monday. */
export const daysText = (days: number[]) => {
  const d = [...days].sort((a, b) => a - b).join()
  if (d === '0,1,2,3,4') return 'Pon–Pet'
  if (d === '0,1,2,3,4,5,6') return 'Svaki dan'
  return [...days].sort((a, b) => a - b).map((i) => DAYS[i]).join(', ')
}

/** Weekday of a 'YYYY-MM-DD' date, 0 = Monday. */
export const weekday = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}
