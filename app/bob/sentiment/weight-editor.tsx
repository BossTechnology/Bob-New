'use client'
// The editor of the mechanical weight (Slice 4, U1). It sends what the user
// typed and shows what the server answers: when the base refuses (a weight
// outside 0..1 is its CHECK) its own message is what appears, not one of ours.
// Blank is NULL: no blend. 0 is a weight (all ORGA).
import { useState } from 'react'
import styles from '../umbrales.module.css'

type Saved = { kind: 'idle' } | { kind: 'busy' } | { kind: 'saved' } | { kind: 'refused'; text: string }

export function WeightEditor({ weight }: { weight: number | null }) {
  const [value, setValue] = useState(weight === null ? '' : String(weight))
  const [state, setState] = useState<Saved>({ kind: 'idle' })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    try {
      const res = await fetch('/api/bob/sentiment/weight', {
        method: 'PUT', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weight: value }),
      })
      const json = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null
      if (res.ok && json?.ok) {
        setState({ kind: 'saved' })
        setTimeout(() => window.location.reload(), 600)
      } else {
        setState({ kind: 'refused', text: json?.error ?? `No se pudo guardar (${res.status}).` })
      }
    } catch {
      setState({ kind: 'refused', text: 'No se pudo guardar: sin conexión con BOb.' })
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>Peso de MECA en la mezcla
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="sin mezcla" />
        <span className={styles.hint}>De 0 (solo ORGA) a 1 (solo MECA). En blanco, sin mezcla. El rango lo valida la base.</span>
      </label>
      <div className={styles.actions}>
        <button className={styles.button} disabled={state.kind === 'busy'}>{state.kind === 'busy' ? 'Guardando…' : 'Guardar peso'}</button>
        {state.kind === 'saved' ? <span className={styles.saved} role="status">Guardado.</span> : null}
        {state.kind === 'refused' ? <span className={styles.refused} role="alert">{state.text}</span> : null}
      </div>
    </form>
  )
}
