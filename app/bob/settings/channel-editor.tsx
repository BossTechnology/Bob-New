'use client'
// The editors of a source channel. They send the fields as typed and show what
// the server answers: the shape of the key, SR-1 and a repeated key come back
// as the server's words. Nothing here reads or sends `config`.
import { useState } from 'react'
import { ADAPTER_KINDS, SOURCE_KEY } from '@/lib/bob/channel-sources.ts'
import type { ChannelSourceRow } from '@/lib/bob/channel-sources-db.ts'
import styles from '../umbrales.module.css'

type Saved = { kind: 'idle' } | { kind: 'busy' } | { kind: 'saved' } | { kind: 'refused'; text: string }

async function send(method: 'POST' | 'PUT', url: string, body: unknown): Promise<Saved> {
  try {
    const res = await fetch(url, {
      method, cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const json = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null
    if (res.ok && json?.ok) return { kind: 'saved' }
    return { kind: 'refused', text: json?.error ?? `No se pudo guardar (${res.status}).` }
  } catch {
    return { kind: 'refused', text: 'No se pudo guardar: sin conexión con BOb.' }
  }
}

function Status({ s }: { s: Saved }) {
  if (s.kind === 'saved') return <span className={styles.saved} role="status">Guardado.</span>
  if (s.kind === 'refused') return <span className={styles.refused} role="alert">{s.text}</span>
  return null
}

const KEY_HINT = 'El nombre de la fuente en la caja: minúsculas, cifras y guiones, de 1 a 32.'
const LAG_HINT = 'Segundos enteros. En blanco: no declarado (no es 0; 0 quiere decir en vivo).'

// Slice-4 §10: a notice only. Turning sentiment on is not done from here.
const ORGA_NOTICE = <>Quitar la capacidad <code>orga_conversation</code> apaga el sentimiento de este canal.</>

function AdapterSelect({ value, set }: { value: string; set: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => set(e.target.value)}>
      <option value="">no declarado</option>
      {ADAPTER_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
    </select>
  )
}

export function ChannelEditor({ c }: { c: ChannelSourceRow }) {
  // The sentinel is not offered as a value to keep: the field starts empty.
  const original = c.key_unset ? '' : c.source_key
  const [key, setKey] = useState(original)
  const [lag, setLag] = useState(c.lag_seconds === null ? '' : String(c.lag_seconds))
  const [adapter, setAdapter] = useState(c.adapter_kind ?? '')
  const [state, setState] = useState<Saved>({ kind: 'idle' })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    // The key travels only when it changes: a key from before this screen
    // that does not have the shape can stay while lag or adapter are edited.
    const body: Record<string, unknown> = { lag_seconds: lag, adapter_kind: adapter }
    if (key !== original) body.source_key = key
    const r = await send('PUT', `/api/bob/channels/${encodeURIComponent(c.id)}`, body)
    setState(r)
    if (r.kind === 'saved') setTimeout(() => window.location.reload(), 600)
  }

  const keyWarn = key !== '' && !SOURCE_KEY.test(key)
  // The server refuses it too (409); the field says so before anyone tries.
  const hint = c.key_locked
    ? 'Este canal ya recibe datos con esta clave: cambiarla separaría su historia, así que se cambia con una migración, no desde aquí.'
    : keyWarn && key === original ? 'Esta clave no tiene la forma de una fuente de la caja; se puede dejar, pero no cambiar a otra igual.' : KEY_HINT
  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>Clave de fuente
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="sin clave" autoComplete="off" spellCheck={false} disabled={c.key_locked} />
        <span className={styles.hint}>{hint}</span>
      </label>
      <label className={styles.field}>Retraso (segundos)
        <input inputMode="numeric" value={lag} onChange={(e) => setLag(e.target.value)} placeholder="no declarado" />
      </label>
      <label className={styles.field}>Adaptador
        <AdapterSelect value={adapter} set={setAdapter} />
      </label>
      {c.orga_conversation ? <p className={styles.hint}>{ORGA_NOTICE}</p> : null}
      <div className={styles.actions}>
        <button className={styles.button} disabled={state.kind === 'busy'}>{state.kind === 'busy' ? 'Guardando…' : 'Guardar'}</button>
        <Status s={state} />
      </div>
    </form>
  )
}

export function NewChannel({ types, adapters }: { types: [string, string][]; adapters: [string, string][] }) {
  const [type, setType] = useState(types[0]?.[0] ?? '')
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [lag, setLag] = useState('')
  const [adapter, setAdapter] = useState('')
  const [state, setState] = useState<Saved>({ kind: 'idle' })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    const r = await send('POST', '/api/bob/channels',
      { channel_type: type, display_name: name, source_key: key, lag_seconds: lag, adapter_kind: adapter })
    setState(r)
    if (r.kind === 'saved') setTimeout(() => window.location.reload(), 600)
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.cardTitle}>Declarar un canal de origen</div>
      <label className={styles.field}>Tipo
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className={styles.field}>Nombre
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </label>
      <label className={styles.field}>Clave de fuente
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="pbx" autoComplete="off" spellCheck={false} />
        <span className={styles.hint}>{KEY_HINT}</span>
      </label>
      <label className={styles.field}>Retraso (segundos)
        <input inputMode="numeric" value={lag} onChange={(e) => setLag(e.target.value)} placeholder="no declarado" />
        <span className={styles.hint}>{LAG_HINT}</span>
      </label>
      <label className={styles.field}>Adaptador
        <select value={adapter} onChange={(e) => setAdapter(e.target.value)}>
          <option value="">no declarado</option>
          {adapters.map(([v, l]) => <option key={v} value={v}>{v} · {l}</option>)}
        </select>
      </label>
      <div className={styles.actions}>
        <button className={styles.button} disabled={state.kind === 'busy'}>{state.kind === 'busy' ? 'Guardando…' : 'Declarar canal'}</button>
        <Status s={state} />
      </div>
    </form>
  )
}
