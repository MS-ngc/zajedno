import { Logo } from './icons'

export type Role = 'passenger' | 'driver'

const ROLE_KEY = 'zajedno.role'
export const savedRole = (): Role => (localStorage.getItem(ROLE_KEY) === 'driver' ? 'driver' : 'passenger')
export const saveRole = (r: Role) => localStorage.setItem(ROLE_KEY, r)

type Props = { name: string; role: Role; onRole: (r: Role) => void; onOpenProfile: () => void }

/** Brand bar with the profile button, and the "Tražim vožnju / Nudim vožnju" switch (prototype seg()). */
export function Top({ name, role, onRole, onOpenProfile }: Props) {
  return (
    <>
      <div className="brandbar">
        <Logo />Zajedno
        <button className="avbtn" aria-label="Tvoj profil" onClick={onOpenProfile}>{name[0]}</button>
      </div>
      <div className="seg" role="tablist" aria-label="Uloga">
        <button role="tab" aria-selected={role === 'passenger'} className={role === 'passenger' ? 'on' : ''} onClick={() => onRole('passenger')}>
          Tražim vožnju
        </button>
        <button role="tab" aria-selected={role === 'driver'} className={role === 'driver' ? 'on' : ''} onClick={() => onRole('driver')}>
          Nudim vožnju
        </button>
      </div>
    </>
  )
}
