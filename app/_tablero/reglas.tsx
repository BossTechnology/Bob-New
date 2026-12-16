'use client'
// Rules. An anomaly rule is evaluated by the engine; a content rule is not
// evaluated by anyone yet, and the panel says so.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { metricLabel } from '@/lib/bob/drilldown.ts'
import { COMPARACION, DIRECCION, METRICAS_DE_ANOMALIA, type ReglaAnomalia, type ReglaContenido } from '@/lib/bob/tablero-ajustes.ts'
import { escribir } from './escribir'
import styles from './tablero.module.css'

const TEMA: Record<string, string> = { temas: 'Temas', acciones: 'Acciones', faq: 'Preguntas', words: 'Palabras' }
const CONDICION: Record<string, string> = { keyword: 'Palabra clave', ranking: 'Posición', frequency: 'Frecuencia', newentry: 'Entrada nueva' }

function Nueva({ alGuardar }: { alGuardar: () => void }) {
  const [regla, setRegla] = useState({ name: '', metric_id: 'abandoned', direction: 'up', deviation: '3', seasonality: 'none', baseline_days: '7' })
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const campo = (k: keyof typeof regla) => ({ value: regla[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setRegla({ ...regla, [k]: e.target.value }) })

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    const fallo = await escribir('/api/bob/anomaly-rules', 'POST', regla)
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    setRegla({ ...regla, name: '' })
    alGuardar()
  }

  return (
    <form className={styles.formulario} onSubmit={guardar}>
      <label>Nombre<input maxLength={200} {...campo('name')} /></label>
      <label>Métrica<select {...campo('metric_id')}>{METRICAS_DE_ANOMALIA.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}</select></label>
      <label>Avisa cuando<select {...campo('direction')}>{Object.entries(DIRECCION).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label>Cuánto se aparta de lo usual (desviaciones)<input type="number" min="0.1" step="0.1" {...campo('deviation')} /></label>
      <label>Se compara<select {...campo('seasonality')}>{Object.entries(COMPARACION).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label>Días de referencia<input type="number" min="1" max="28" step="1" {...campo('baseline_days')} /></label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.botones}><button type="submit" disabled={ocupado}>Agregar</button></div>
    </form>
  )
}

export function Reglas({ anomalias, contenido, puedeEditar }: { anomalias: ReglaAnomalia[]; contenido: ReglaContenido[]; puedeEditar: boolean }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <section className={styles.bloque}>
        <h3>Anomalías</h3>
        {anomalias.length === 0 && <p className={styles.nota}>No hay reglas de anomalía.</p>}
        <ul className={styles.tarjetas}>
          {anomalias.map((r) => (
            <li key={r.id} className={styles.tarjeta}>
              <p><b>{r.name || 'Sin nombre'}</b> · {metricLabel(r.metric_id)}</p>
              {r.completa
                ? <p>{DIRECCION[r.direction as keyof typeof DIRECCION]} {r.deviation} desviaciones · {r.baseline_days} días · {r.enabled ? 'activa' : 'apagada'}</p>
                : <p>Incompleta: BOb no la evalúa.</p>}
              {puedeEditar && r.completa && (
                <div className={styles.botones}>
                  <button
                    type="button"
                    onClick={async () => {
                      const fallo = await escribir(`/api/bob/anomaly-rules/${r.id}`, 'PUT', { enabled: !r.enabled })
                      setError(fallo)
                      if (!fallo) router.refresh()
                    }}
                  >{r.enabled ? 'Apagar' : 'Activar'}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </section>
      {puedeEditar && (
        <section className={styles.bloque}>
          <h3>Nueva regla de anomalía</h3>
          <Nueva alGuardar={() => router.refresh()} />
        </section>
      )}
      <section className={styles.bloque}>
        <h3>Contenido</h3>
        <p className={styles.nota}>BOb todavía no evalúa las reglas de Temas, Acciones, Preguntas y Palabras.</p>
        <ul className={styles.tarjetas}>
          {contenido.map((r) => (
            <li key={r.id} className={styles.tarjeta}>
              <p><b>{r.name || 'Sin nombre'}</b> · {TEMA[r.metric_id] ?? r.metric_id}</p>
              <p>{CONDICION[r.condition] ?? r.condition}{r.value ? `: ${r.value}` : ''}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
