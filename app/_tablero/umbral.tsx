'use client'
// The Configuración tab of a metric, as the demo draws it: the Threshold
// accordion (which bound, Enabled and its value, Peak-Time Exception with its
// windows) and, under it, the Responses accordion the page passes in. Every
// change is saved on its own through PUT /api/bob/thresholds/:metric, the same
// route the old screen uses. The time zone is not asked: the stored one stays.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { aCampo, deCampo, type PeakWindow } from '@/lib/bob/thresholds.ts'
import { conGrupo, GRUPOS_DE_DIAS, grupoDeVentana, MODOS_PICO, nuevaVentana } from '@/lib/bob/tablero-umbral.ts'
import { escribir } from './escribir'
import styles from './tablero.module.css'

const texto = (n: number | null) => (n === null ? '' : String(n))

export type UmbralDeMetrica = {
  metricId: string
  // Its limit is an average time, typed in minutes.
  duracion: boolean
  upper: number | null
  lower: number | null
  peakMode: string
  windows: PeakWindow[]
  // Where days and a zone can be stored (BOb-engine 3.5), and the zone they are read in.
  zonas: boolean
  zona: string | null
  cooldown: number | null
  escalation: number | null
  dwell: number | null
}

export function Umbral({ t, puedeEditar, children }: { t: UmbralDeMetrica; puedeEditar: boolean; children?: React.ReactNode }) {
  const router = useRouter()
  const [lado, setLado] = useState<'upper' | 'lower'>(t.upper === null && t.lower !== null ? 'lower' : 'upper')
  const [limites, setLimites] = useState({ upper: aCampo(t.upper, t.duracion), lower: aCampo(t.lower, t.duracion) })
  const [modo, setModo] = useState(t.peakMode)
  const [ventanas, setVentanas] = useState<PeakWindow[]>(t.windows)
  const [error, setError] = useState<string | null>(null)

  async function guardar(next: { limites?: typeof limites; modo?: string; ventanas?: PeakWindow[] }) {
    const l = next.limites ?? limites
    const w = next.ventanas ?? ventanas
    const fallo = await escribir(`/api/bob/thresholds/${encodeURIComponent(t.metricId)}`, 'PUT', {
      upper: deCampo(l.upper, t.duracion), lower: deCampo(l.lower, t.duracion), peak_mode: next.modo ?? modo, windows: w,
      cooldown: texto(t.cooldown), escalation: texto(t.escalation), dwell: texto(t.dwell),
    })
    setError(fallo)
    if (!fallo) router.refresh()
  }

  const activo = limites[lado].trim() !== ''
  const cambiarLimite = (v: string) => {
    const l = { ...limites, [lado]: v }
    setLimites(l)
    return l
  }
  const ventana = (i: number, w: PeakWindow) => {
    const v = ventanas.map((x, j) => (j === i ? w : x))
    setVentanas(v)
    return v
  }

  return (
    <>
      <p className={styles.nota}>Avisa cuando esta métrica cruza un límite que tú pones.</p>
      <details open className={styles.acordeon}>
        <summary>Umbral</summary>
        <fieldset disabled={!puedeEditar} className={styles.umbral}>
          <select aria-label="Límite" value={lado} onChange={(e) => setLado(e.target.value as 'upper' | 'lower')}>
            <option value="upper">Superior — supera el máximo</option>
            <option value="lower">Inferior — baja del mínimo</option>
          </select>
          <div className={styles.limiteFila}>
            <label>
              <input
                type="checkbox" checked={activo}
                onChange={(e) => {
                  // Off clears the bound, on offers the field empty: nothing is saved until it has a number.
                  if (!e.target.checked) void guardar({ limites: cambiarLimite('') })
                  else setLimites({ ...limites, [lado]: '0' })
                }}
              /> Activo
            </label>
            <input
              type="number" inputMode="decimal" step="any" aria-label="Valor del límite" value={limites[lado]} disabled={!activo}
              onChange={(e) => cambiarLimite(e.target.value)}
              onBlur={() => { if (activo) void guardar({}) }}
            />
            <span>{t.duracion ? 'min (promedio)' : ''}</span>
          </div>
          <p className={styles.etiqueta}>Excepción en hora pico</p>
          <div className={styles.radios} role="radiogroup" aria-label="Excepción en hora pico">
            {Object.entries(MODOS_PICO).map(([k, texto]) => (
              <label key={k}>
                <input type="radio" name={`pico-${t.metricId}`} checked={modo === k} onChange={() => { setModo(k); void guardar({ modo: k }) }} /> {texto}
              </label>
            ))}
          </div>
          {modo === 'observed' && <p className={styles.nota}>Todavía no se evalúa: BOb no aprende horas pico por su cuenta.</p>}
          {modo === 'manual' && (
            <>
              {ventanas.map((w, i) => (
                <div className={styles.ventana} key={i}>
                  <input type="time" aria-label="Inicio" value={w.start} onChange={(e) => { const v = ventana(i, { ...w, start: e.target.value }); if (e.target.value) void guardar({ ventanas: v }) }} />
                  <span aria-hidden="true">→</span>
                  <input type="time" aria-label="Fin" value={w.end} onChange={(e) => { const v = ventana(i, { ...w, end: e.target.value }); if (e.target.value) void guardar({ ventanas: v }) }} />
                  {t.zonas && (
                    <select
                      aria-label="Días" value={grupoDeVentana(w)}
                      onChange={(e) => void guardar({ ventanas: ventana(i, conGrupo(w, e.target.value as keyof typeof GRUPOS_DE_DIAS)) })}
                    >
                      {Object.entries(GRUPOS_DE_DIAS).map(([k, texto]) => <option key={k} value={k}>{texto}</option>)}
                      {grupoDeVentana(w) === 'custom' && <option value="custom">Otros días</option>}
                    </select>
                  )}
                  <button type="button" aria-label="Quitar ventana" className={styles.equis} onClick={() => { const v = ventanas.filter((_, j) => j !== i); setVentanas(v); void guardar({ ventanas: v }) }}>×</button>
                </div>
              ))}
              <div className={styles.botones}>
                <button type="button" onClick={() => { const v = [...ventanas, nuevaVentana(t.zonas)]; setVentanas(v); void guardar({ ventanas: v }) }}>+ Ventana</button>
              </div>
              <p className={styles.nota}>{t.zonas ? `Horas de ${t.zona ?? 'UTC'}.` : 'Horas en UTC.'}</p>
            </>
          )}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </fieldset>
      </details>
      {children}
    </>
  )
}
