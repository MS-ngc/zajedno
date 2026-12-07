import { useState, type FormEvent } from 'react'
import { saveProfile, signIn, signOut, type Profile } from './api'
import { Icon, Logo } from './icons'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const result = await signIn(email, password)
    setBusy(false)
    if (result === 'wrong') setError('Pogrešan e-mail ili lozinka.')
    if (result === 'offline') setError('Nema veze s poslužiteljem. Pokušaj ponovno.')
  }

  return (
    <form className="screen" onSubmit={submit}>
      <div className="brandbar"><Logo />Zajedno</div>
      <div className="appbar"><h1>Prijava</h1></div>
      <div className="body">
        <label className="f">E-mail
          <input className="in" type="email" autoComplete="username" required value={email}
            onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="f">Lozinka
          <input className="in" type="password" autoComplete="current-password" required value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <div className="foot">
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Prijavljujem…' : 'Prijavi se'}</button>
      </div>
    </form>
  )
}

type Props = {
  userId: string
  profile: Profile | null
  onSaved: (p: Profile) => void
  /** Present when editing an existing profile; absent on first sign-in. */
  onBack?: () => void
}

export function ProfileScreen({ userId, profile, onSaved, onBack }: Props) {
  const [name, setName] = useState(profile?.display_name ?? '')
  const [drives, setDrives] = useState(Boolean(profile?.car))
  const [car, setCar] = useState(profile?.car ?? '')
  const [plate, setPlate] = useState(profile?.plate ?? '')
  const [errors, setErrors] = useState<{ name?: string; car?: string; save?: string }>({})
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    const next: typeof errors = {}
    if (n.length < 2 || n.length > 40) next.name = 'Upiši ime (2 do 40 znakova).'
    if (drives && (!car.trim() || !plate.trim())) next.car = 'Upiši auto i registraciju.'
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    try {
      onSaved(await saveProfile(userId, {
        display_name: n,
        car: drives ? car.trim() : null,
        plate: drives ? plate.trim().toUpperCase() : null,
      }))
    } catch {
      setErrors({ save: 'Spremanje nije uspjelo. Pokušaj ponovno.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="screen" onSubmit={submit} noValidate>
      {onBack ? (
        <div className="appbar">
          <button type="button" className="ib" aria-label="Natrag" onClick={onBack}><Icon.back /></button>
          <h1>Tvoj profil</h1>
        </div>
      ) : (
        <>
          <div className="brandbar"><Logo />Zajedno</div>
          <div className="appbar"><h1>Tvoj profil</h1></div>
        </>
      )}
      <div className="body">
        <p className="muted">Ovako te vide vozači i putnici.</p>
        <label className="f">Ime
          <input className="in" autoComplete="name" placeholder="Marko S." maxLength={40} value={name}
            aria-invalid={Boolean(errors.name)} onChange={(e) => setName(e.target.value)} />
          {errors.name && <span className="err">{errors.name}</span>}
        </label>
        <div className="switchrow">
          <span id="drives-label">Vozim auto</span>
          <button type="button" className={`sw${drives ? ' on' : ''}`} role="switch" aria-checked={drives}
            aria-labelledby="drives-label" onClick={() => setDrives(!drives)} />
        </div>
        {drives && (
          <>
            <label className="f">Auto
              <input className="in" placeholder="Škoda Octavia, srebrna" maxLength={60} value={car}
                aria-invalid={Boolean(errors.car && !car.trim())} onChange={(e) => setCar(e.target.value)} />
            </label>
            <label className="f">Registracija
              <input className="in caps" placeholder="ZG 1234-AB" maxLength={12} autoCapitalize="characters" value={plate}
                aria-invalid={Boolean(errors.car && !plate.trim())} onChange={(e) => setPlate(e.target.value)} />
            </label>
            {errors.car && <span className="err">{errors.car}</span>}
          </>
        )}
        {errors.save && <p className="err" role="alert">{errors.save}</p>}
        {onBack && (
          <button type="button" className="btn sec" onClick={() => signOut()}>Odjavi se</button>
        )}
      </div>
      <div className="foot">
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Spremam…' : 'Spremi'}</button>
      </div>
    </form>
  )
}
