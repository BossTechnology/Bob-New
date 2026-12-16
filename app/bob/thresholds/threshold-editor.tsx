'use client'
// The editors of a threshold and of a response level. They send the fields as
// the user typed them and show what the server answers: when the base refuses
// (the 300 s floors, the shape of a peak window, the side of a trigger level)
// its own message is what appears, not one of ours.
import { useState, useSyncExternalStore } from 'react'
import { aCampo, deCampo, DIAS, durationLabel, type PeakWindow } from '@/lib/bob/thresholds.ts'
import type { Durations } from '@/lib/bob/thresholds-db.ts'
import styles from '../umbrales.module.css'

type Saved = { kind: 'idle' } | { kind: 'busy' } | { kind: 'saved' } | { kind: 'refused'; text: string }

async function put(url: string, body: unknown): Promise<Saved> {
  try {
    const res = await fetch(url, {
      method: 'PUT', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const json = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null
    if (res.ok && json?.ok) return { kind: 'saved' }
    return { kind: 'refused', text: json?.error ?? `No se pudo guardar (${res.status}).` }
  } catch {
    return { kind: 'refused', text: 'No se pudo guardar: sin conexión con BOb.' }
  }
}

const show = (n: number | null) => (n === null ? '' : String(n))

function Status({ s }: { s: Saved }) {
  if (s.kind === 'saved') return <span className={styles.saved} role="status">Guardado.</span>
  if (s.kind === 'refused') return <span className={styles.refused} role="alert">{s.text}</span>
  return null
}

const unidad = (duracion: boolean) => (duracion ? ' (minutos, promedio)' : '')

export type EditableThreshold = {
  metricId: string
  // Its limit is an average time, typed in minutes.
  duration?: boolean
  upper: number | null
  lower: number | null
  peakMode: string
  windows: PeakWindow[]
  // The zone the windows are read in. Absent: the base has no days or zones.
  zone?: string
  cooldown: number | null
  escalation: number | null
  dwell: number | null
  defaults: Durations
}

// The browser's list, read after mounting: the server's may differ.
const none = () => () => {}
let conocidas: string[] | undefined
const zonasDelNavegador = () => (conocidas ??= ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')])

function Zona({ value, onChange }: { value: string; onChange: (z: string) => void }) {
  const lista = useSyncExternalStore(none, zonasDelNavegador, () => null)
  const opciones = lista?.includes(value) ? lista : [value, ...(lista ?? [])]
  return (
    <label className={styles.field}>Zona horaria
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {opciones.map((z) => <option key={z} value={z}>{z}</option>)}
      </select>
    </label>
  )
}

// All seven is every day, which a window says by having no days at all.
function Dias({ w, onChange }: { w: PeakWindow; onChange: (w: PeakWindow) => void }) {
  const on = (n: number) => w.days?.includes(n) ?? true
  function toggle(n: number) {
    const days = DIAS.map(([d]) => d).filter((d) => (d === n ? !on(d) : on(d)))
    onChange({ start: w.start, end: w.end, ...(days.length === DIAS.length ? {} : { days }) })
  }
  return (
    <span className={styles.days} role="group" aria-label="Días">
      {DIAS.map(([n, texto]) => (
        <label key={n}><input type="checkbox" checked={on(n)} onChange={() => toggle(n)} />{texto}</label>
      ))}
    </span>
  )
}

export function ThresholdEditor({ t, technical }: { t: EditableThreshold; technical: boolean }) {
  const min = t.duration === true
  const [upper, setUpper] = useState(aCampo(t.upper, min))
  const [lower, setLower] = useState(aCampo(t.lower, min))
  const [mode, setMode] = useState(t.peakMode)
  // A list is the only thing that means days: an older row may hold a word there.
  const guardadas = t.windows.map((w) => ({ start: w.start, end: w.end, ...(t.zone && Array.isArray(w.days) ? { days: w.days } : {}) }))
  const [windows, setWindows] = useState<PeakWindow[]>(guardadas)
  const [zone, setZone] = useState(t.zone)
  const [cooldown, setCooldown] = useState(show(t.cooldown))
  const [escalation, setEscalation] = useState(show(t.escalation))
  const [dwell, setDwell] = useState(show(t.dwell))
  const [state, setState] = useState<Saved>({ kind: 'idle' })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    const r = await put(`/api/bob/thresholds/${encodeURIComponent(t.metricId)}`,
      { upper: deCampo(upper, min), lower: deCampo(lower, min), peak_mode: mode, windows, ...(zone === undefined ? {} : { timezone: zone }), cooldown, escalation, dwell })
    setState(r)
    if (r.kind === 'saved') setTimeout(() => window.location.reload(), 600)
  }

  // CF-21: cancel puts back everything that was saved.
  function restore() {
    setUpper(aCampo(t.upper, min))
    setLower(aCampo(t.lower, min))
    setMode(t.peakMode)
    setWindows(guardadas)
    setZone(t.zone)
    setCooldown(show(t.cooldown))
    setEscalation(show(t.escalation))
    setDwell(show(t.dwell))
    setState({ kind: 'idle' })
  }

  const inherit = (d: number) => `hereda ${durationLabel(d)}`
  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>Límite superior{unidad(min)}
        <input inputMode="decimal" value={upper} onChange={(e) => setUpper(e.target.value)} placeholder="sin límite" />
      </label>
      <label className={styles.field}>Límite inferior{unidad(min)}
        <input inputMode="decimal" value={lower} onChange={(e) => setLower(e.target.value)} placeholder="sin límite" />
      </label>
      <label className={styles.field}>Horas pico
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="off">Sin ventanas</option>
          <option value="manual">Ventanas manuales</option>
          <option value="observed">Observado (todavía no soportado)</option>
        </select>
      </label>
      <label className={styles.field}>Enfriamiento (segundos)
        <input inputMode="numeric" value={cooldown} onChange={(e) => setCooldown(e.target.value)} placeholder={inherit(t.defaults.cooldown_seconds)} />
        <span className={styles.hint}>En blanco, hereda del sistema. Mínimo: lo dice la base.</span>
      </label>
      <label className={styles.field}>Escalamiento tras (segundos)
        <input inputMode="numeric" value={escalation} onChange={(e) => setEscalation(e.target.value)} placeholder={inherit(t.defaults.escalation_after_seconds)} />
        <span className={styles.hint}>Tiempo sostenido, no tiempo sin reconocer.</span>
      </label>
      <label className={styles.field}>Recuperación (segundos)
        <input inputMode="numeric" value={dwell} onChange={(e) => setDwell(e.target.value)} placeholder={inherit(t.defaults.recovery_dwell_seconds)} />
        <span className={styles.hint}>Tiempo de vuelta dentro del límite antes de recuperar.</span>
      </label>
      <fieldset className={styles.windows} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={styles.dim}>
          Ventanas pico (hora {zone === undefined ? 'UTC' : 'de la zona elegida'}{technical ? ', HH:MM' : ''})
        </legend>
        {zone === undefined ? null : <Zona value={zone} onChange={setZone} />}
        {windows.map((w, i) => (
          <div className={styles.windowRow} key={i}>
            <input aria-label="Inicio" value={w.start} placeholder="09:00"
              onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
            <span>→</span>
            <input aria-label="Fin" value={w.end} placeholder="11:00"
              onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
            {zone === undefined ? null : <Dias w={w} onChange={(n) => setWindows(windows.map((x, j) => (j === i ? n : x)))} />}
            <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={() => setWindows(windows.filter((_, j) => j !== i))}>Quitar</button>
          </div>
        ))}
        <div><button type="button" className={`${styles.button} ${styles.quiet}`} onClick={() => setWindows([...windows, { start: '', end: '' }])}>Agregar ventana</button></div>
      </fieldset>
      <div className={styles.actions}>
        <button className={styles.button} disabled={state.kind === 'busy'}>{state.kind === 'busy' ? 'Guardando…' : 'Guardar umbral'}</button>
        <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={restore}>Cancelar</button>
        <Status s={state} />
      </div>
    </form>
  )
}

export function NewThreshold({ metrics, defaults }: { metrics: { id: string; label: string; duration?: boolean }[]; defaults: Durations }) {
  const [metric, setMetric] = useState(metrics[0]?.id ?? '')
  const min = metrics.find((m) => m.id === metric)?.duration === true
  const [upper, setUpper] = useState('')
  const [lower, setLower] = useState('')
  const [state, setState] = useState<Saved>({ kind: 'idle' })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    const r = await put(`/api/bob/thresholds/${encodeURIComponent(metric)}`,
      { upper: deCampo(upper, min), lower: deCampo(lower, min), peak_mode: 'off', windows: [], cooldown: '', escalation: '', dwell: '' })
    setState(r)
    if (r.kind === 'saved') setTimeout(() => window.location.reload(), 600)
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>Métrica
        <select value={metric} onChange={(e) => setMetric(e.target.value)}>
          {metrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label className={styles.field}>Límite superior{unidad(min)}
        <input inputMode="decimal" value={upper} onChange={(e) => setUpper(e.target.value)} placeholder="sin límite" />
      </label>
      <label className={styles.field}>Límite inferior{unidad(min)}
        <input inputMode="decimal" value={lower} onChange={(e) => setLower(e.target.value)} placeholder="sin límite" />
      </label>
      <div className={styles.actions}>
        <button className={styles.button} disabled={state.kind === 'busy' || !metric}>Crear umbral</button>
        <span className={styles.dim}>Enfriamiento {durationLabel(defaults.cooldown_seconds)}, escalamiento {durationLabel(defaults.escalation_after_seconds)}, recuperación {durationLabel(defaults.recovery_dwell_seconds)} hasta que los cambies.</span>
        <Status s={state} />
      </div>
    </form>
  )
}

export function LevelEditor({ responseId, level, sustained, duration = false }: { responseId: string; level: number | null; sustained: number | null; duration?: boolean }) {
  const [lvl, setLvl] = useState(aCampo(level, duration))
  const [sus, setSus] = useState(show(sustained))
  const [state, setState] = useState<Saved>({ kind: 'idle' })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    setState(await put(`/api/bob/responses/${encodeURIComponent(responseId)}/level`, { trigger_level: deCampo(lvl, duration), sustained_for: sus }))
  }
  return (
    <form className={styles.windowRow} onSubmit={submit}>
      <label className={styles.field}>Nivel{duration ? ' (min)' : ''}
        <input inputMode="decimal" value={lvl} onChange={(e) => setLvl(e.target.value)} placeholder="el límite" />
      </label>
      <label className={styles.field}>Sostenido (s)
        <input inputMode="numeric" value={sus} onChange={(e) => setSus(e.target.value)} placeholder="1er bucket" />
      </label>
      <button className={`${styles.button} ${styles.quiet}`} disabled={state.kind === 'busy'}>Guardar nivel</button>
      <Status s={state} />
    </form>
  )
}
