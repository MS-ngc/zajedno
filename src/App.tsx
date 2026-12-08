import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getMyProfile, supabase, type Profile } from './api'
import { Login, ProfileScreen } from './Auth'
import { Driver } from './Driver'
import { Rides } from './Rides'
import { savedRole, saveRole, Top, type Role } from './Top'

// Signed out -> Login. Signed in without a profile -> Profile (first time).
// Otherwise the search (Tražim vožnju) or the driver's routes (Nudim vožnju).
export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)
  const [editing, setEditing] = useState(false)
  const [role, setRole] = useState<Role>(savedRole)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  useEffect(() => {
    setProfile(undefined)
    setEditing(false)
    setLoadError(false)
    if (!userId) return
    getMyProfile().then(setProfile, () => setLoadError(true))
  }, [userId])

  if (session === undefined) return null
  if (!session) return <Login />
  if (loadError) {
    return (
      <main className="screen">
        <div className="empty">
          <h2>Nema veze</h2>
          <p>Profil se ne može učitati. Provjeri vezu i pokušaj ponovno.</p>
          <button className="btn sec" onClick={() => location.reload()}>Pokušaj ponovno</button>
        </div>
      </main>
    )
  }
  if (profile === undefined) return null
  if (!profile || editing) {
    return (
      <ProfileScreen
        userId={session.user.id}
        profile={profile}
        onSaved={(p) => {
          setProfile(p)
          setEditing(false)
        }}
        onBack={profile ? () => setEditing(false) : undefined}
      />
    )
  }
  const top = (
    <Top
      name={profile.display_name}
      role={role}
      onRole={(r) => { saveRole(r); setRole(r) }}
      onOpenProfile={() => setEditing(true)}
    />
  )
  return role === 'driver'
    ? <Driver top={top} profile={profile} onOpenProfile={() => setEditing(true)} />
    : <Rides top={top} />
}
