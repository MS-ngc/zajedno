export const DAYS = ['Pon', 'Uto', 'Sri', 'Čet', 'Pet', 'Sub', 'Ned']
export const DAYS_FULL = ['Ponedjeljak', 'Utorak', 'Srijeda', 'Četvrtak', 'Petak', 'Subota', 'Nedjelja']

export const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
export const eur = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`
export const rating = (n: number) => Number(n).toFixed(1).replace('.', ',')
export const seatsText = (n: number) =>
  n === 1 ? '1 slobodno mjesto' : n >= 2 && n <= 4 ? `${n} slobodna mjesta` : `${n} slobodnih mjesta`
export const diffText = (d: number) =>
  d === 0 ? 'točno u tvoje vrijeme' : `${Math.abs(d)} min ${d < 0 ? 'prije' : 'poslije'} tvog vremena`
