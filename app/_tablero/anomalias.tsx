'use client'
// Configuración › Anomalías, as the demo draws it: a selector between the
// rules someone anticipated (known) and what BOb detects on its own (unknown).
// The known ones are this metric's anomaly rules, which the engine evaluates.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { COMPARACION, DIRECCION, type ReglaAnomalia } from '@/lib/bob/tablero-ajustes.ts'
import { escribir } from './escribir'
import styles from './tablero.module.css'

type Vista = 'conocidas' | 'desconocidas'
const VISTAS: Record<Vista, string> = {
  conocidas: 'Conocidas — patrones anticipados',
  desconocidas: 'Desconocidas — detección estadística',
}

function Nueva({ metrica, alTerminar }: { metrica: string; alTerminar: () => void }) {
  const router = useRouter()
  const [regla, setRegla] = useState({ name: '', direction: 'up', deviation: '3', seasonality: 'none', baseline_days: '7' })
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const campo = (k: keyof typeof regla) => ({
    value: regla[k], disabled: ocupado,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setRegla({ ...regla, [k]: e.target.value }),
  })

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    const fallo = await escribir('/api/bob/anomaly-rules', 'POST', { ...regla, metric_id: metrica })
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    alTerminar()
    router.refresh()
  }

  return (
    <form className={styles.reglaTarjeta} onSubmit={guardar}>
      <div className={styles.filaRegla}>
        <input aria-label="Nombre de la regla" placeholder="Nombre de la regla" maxLength={200} {...campo('name')} />
        <button type="button" className={styles.equis} aria-label="Descartar regla" onClick={alTerminar}>×</button>
      </div>
      <select aria-label="Avisa cuando" {...campo('direction')}>
        {Object.entries(DIRECCION).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      <label className={styles.campo}>Cuánto se aparta de lo usual (desviaciones)
        <input type="number" min="0.1" step="0.1" {...campo('deviation')} />
      </label>
      <select aria-label="Se compara" {...campo('seasonality')}>
        {Object.entries(COMPARACION).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      <label className={styles.campo}>Días de referencia
        <input type="number" min="1" max="28" step="1" {...campo('baseline_days')} />
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.botones}>
        <button type="submit" disabled={ocupado}>Guardar</button>
        <button type="button" disabled={ocupado} onClick={alTerminar}>Cancelar</button>
      </div>
    </form>
  )
}

function Conocida({ r, puedeEditar }: { r: ReglaAnomalia; puedeEditar: boolean }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className={styles.reglaTarjeta}>
      <p className={styles.nombreRegla}><b>{r.name || 'Sin nombre'}</b>{r.completa && <span>{r.enabled ? 'Activa' : 'Apagada'}</span>}</p>
      {r.completa
        ? <p className={styles.nota}>
            {DIRECCION[r.direction as keyof typeof DIRECCION]} {r.deviation} desviaciones · {r.baseline_days} días ·{' '}
            {COMPARACION[r.seasonality as keyof typeof COMPARACION] ?? r.seasonality}
          </p>
        : <p className={styles.nota}>Incompleta: BOb no la evalúa.</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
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
    </div>
  )
}

const Detectada = ({ nivel, texto }: { nivel: 'critica' | 'advertencia'; texto: string }) => (
  <div className={styles.reglaTarjeta}>
    <p className={styles.nombreRegla}><i className={nivel === 'critica' ? styles.puntoRojo : styles.puntoAmbar} aria-hidden /><b>{texto}</b></p>
    <p className={styles.nota}>BOb todavía no responde a lo que detecta solo.</p>
  </div>
)

export function Anomalias({ metrica, reglas, puedeEditar }: { metrica: string; reglas: ReglaAnomalia[]; puedeEditar: boolean }) {
  const [vista, setVista] = useState<Vista>('conocidas')
  const [nueva, setNueva] = useState(false)
  return (
    <section className={styles.bloque}>
      <p className={`${styles.nota} ${styles.notaAnomalias}`}>Patrones que vale la pena señalar sin un umbral.</p>
      <div className={styles.filaRegla}>
        <select className={styles.selectorVista} aria-label="Tipo de anomalía" value={vista} onChange={(e) => setVista(e.target.value as Vista)}>
          {Object.entries(VISTAS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
        {vista === 'conocidas' && puedeEditar && (
          <div className={styles.botones}><button type="button" onClick={() => setNueva(true)}>+ Regla</button></div>
        )}
      </div>
      {vista === 'conocidas'
        ? <>
            {reglas.length === 0 && !nueva && <p className={styles.nota}>Esta métrica no tiene reglas de anomalía.</p>}
            {reglas.map((r) => <Conocida key={`${r.id}:${r.enabled}`} r={r} puedeEditar={puedeEditar} />)}
            {nueva && <Nueva metrica={metrica} alTerminar={() => setNueva(false)} />}
          </>
        : <>
            <Detectada nivel="critica" texto="En anomalía crítica" />
            <Detectada nivel="advertencia" texto="En anomalía de advertencia" />
          </>}
    </section>
  )
}
