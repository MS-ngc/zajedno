import { useEffect, useId, useRef, useState } from 'react'
import { recentPlaces, rememberPlace, searchPlaces, type Place } from './places'

type Props = {
  label: string
  value: Place | null
  onChange: (p: Place | null) => void
  testPlaces: Place[]
}

type Group = { title: string; places: Place[] }

/** Address input with suggestions: recent and test addresses when empty, Photon from 3 letters. */
export function AddressField({ label, value, onChange, testPlaces }: Props) {
  const id = useId()
  const [text, setText] = useState(value?.name ?? '')
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<Place[] | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle')
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  // A value chosen elsewhere (the first test addresses) shows up in the input.
  useEffect(() => { if (value) setText(value.name) }, [value])

  // Photon search, 300 ms after the last key, only the latest request counts.
  const typed = text.trim()
  const searching = open && typed.length >= 3 && typed !== value?.name
  useEffect(() => {
    if (!searching) {
      setFound(null)
      setState('idle')
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setState('busy')
      searchPlaces(typed, ctl.signal).then(
        (p) => { setFound(p); setState('idle') },
        (e) => { if (!ctl.signal.aborted) { setFound(null); setState('error') } void e },
      )
    }, 300)
    return () => { clearTimeout(t); ctl.abort() }
  }, [typed, searching])

  const groups: Group[] = searching
    ? [{ title: '', places: found ?? [] }]
    : [
        { title: 'Nedavno', places: recentPlaces() },
        { title: 'Testne adrese', places: testPlaces },
      ].filter((g) => g.places.length)
  if (state === 'error') groups.push({ title: 'Testne adrese', places: testPlaces })
  const flat = groups.flatMap((g) => g.places)

  function pick(p: Place) {
    rememberPlace(p)
    onChange(p)
    setText(p.name)
    setOpen(false)
    setActive(-1)
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(flat.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter' && open && flat[active]) { e.preventDefault(); pick(flat[active]) }
    else if (e.key === 'Escape') { setOpen(false); setText(value?.name ?? '') }
  }

  let n = -1
  return (
    <div
      className="addr"
      ref={box}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node)) {
          setOpen(false)
          if (!value) setText('')
          else setText(value.name)
        }
      }}
    >
      <label className="f" htmlFor={id}>{label}</label>
      <input
        id={id}
        className="in"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-o${active}` : undefined}
        autoComplete="off"
        placeholder="Upiši ulicu i broj"
        value={text}
        onFocus={(e) => { setOpen(true); e.target.select() }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(-1); if (value) onChange(null) }}
        onKeyDown={onKey}
      />
      {open && (
        <div className="sugg" id={`${id}-list`} role="listbox" aria-label={`${label}: prijedlozi`}>
          {state === 'busy' && !found && <div className="muted sg">Tražim…</div>}
          {state === 'error' && <div className="err sg" role="alert">Pretraga adresa ne radi. Provjeri vezu.</div>}
          {searching && state === 'idle' && found && !found.length && <div className="muted sg">Nema takve adrese u Hrvatskoj.</div>}
          {!searching && typed.length > 0 && typed !== value?.name && <div className="muted sg">Upiši barem 3 slova.</div>}
          {groups.map((g) => (
            <div key={g.title || 'found'} role="group" aria-label={g.title || 'Prijedlozi'}>
              {g.title && <div className="sgt">{g.title}</div>}
              {g.places.map((p) => {
                n++
                const i = n
                return (
                  <div
                    key={`${p.name}-${i}`}
                    id={`${id}-o${i}`}
                    role="option"
                    aria-selected={i === active}
                    tabIndex={-1}
                    className={`sgo${i === active ? ' on' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(p)}
                  >
                    <b>{p.name}</b>
                    {p.hint && <span className="muted">{p.hint}</span>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
