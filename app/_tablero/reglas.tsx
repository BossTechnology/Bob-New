'use client'
// Rules. An anomaly rule is evaluated by the engine; a content rule is not
// evaluated by anyone yet, and the panel says so.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { metricLabel } from '@/lib/bob/drilldown.ts'
import {
  COMPARACION, CONDICIONES_DE_CONTENIDO, DIRECCION, METRICAS_DE_ANOMALIA, TEMAS_DE_CONTENIDO,
  type Bot, type Contacto, type ReglaAnomalia, type ReglaContenido, type RespuestaDeRegla,
} from '@/lib/bob/tablero-ajustes.ts'
import { escribir } from './escribir'
import { NuevaRespuesta, Quitar } from './gestion'
import styles from './tablero.module.css'

const TEMA: Record<string, string> = TEMAS_DE_CONTENIDO
const CONDICION: Record<string, string> = CONDICIONES_DE_CONTENIDO
const TIPO_RESPUESTA: Record<string, string> = { alert: 'Alerta', alarm: 'Alarma', action: 'Acción' }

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

function NuevaDeContenido({ alGuardar }: { alGuardar: () => void }) {
  const [regla, setRegla] = useState({ name: '', metric_id: 'temas', condition: 'keyword', value: '' })
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const campo = (k: keyof typeof regla) => ({ value: regla[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setRegla({ ...regla, [k]: e.target.value }) })
  const conValor = regla.condition === 'keyword' || regla.condition === 'frequency'

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    const fallo = await escribir('/api/bob/text-rules', 'POST', regla)
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    setRegla({ ...regla, name: '', value: '' })
    alGuardar()
  }

  return (
    <form className={styles.formulario} onSubmit={guardar}>
      <label>Nombre<input maxLength={200} {...campo('name')} /></label>
      <label>Se aplica a<select {...campo('metric_id')}>{Object.entries(TEMAS_DE_CONTENIDO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label>Condición<select {...campo('condition')}>{Object.entries(CONDICIONES_DE_CONTENIDO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      {conValor && <label>{regla.condition === 'keyword' ? 'Palabra clave' : 'Veces'}<input maxLength={200} {...campo('value')} /></label>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.botones}><button type="submit" disabled={ocupado}>Agregar</button></div>
    </form>
  )
}

function Respuestas({ lista, puedeEditar }: { lista: RespuestaDeRegla[]; puedeEditar: boolean }) {
  if (lista.length === 0) return <p className={styles.nota}>Sin respuestas: la regla no avisa a nadie.</p>
  return (
    <ul>
      {lista.map((x) => (
        <li key={x.id}>
          {TIPO_RESPUESTA[x.type] ?? x.type}{x.name ? ` · ${x.name}` : ''}
          {puedeEditar && <Quitar url={`/api/bob/responses/${x.id}`} aviso="¿Quitar esta respuesta?" />}
        </li>
      ))}
    </ul>
  )
}

export function Reglas({ anomalias, contenido, respuestas, puedeEditar, contactos, bots }: {
  anomalias: ReglaAnomalia[]; contenido: ReglaContenido[]; respuestas: RespuestaDeRegla[]; puedeEditar: boolean; contactos: Contacto[]; bots: Bot[]
}) {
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
              <Respuestas lista={respuestas.filter((x) => x.anomaly_rule_id === r.id)} puedeEditar={puedeEditar} />
              {puedeEditar && (
                <>
                  <NuevaRespuesta padre="anomaly_rule_id" id={r.id} contactos={contactos} bots={bots} />
                  <Quitar url={`/api/bob/anomaly-rules/${r.id}`} texto="Quitar regla" aviso="¿Quitar esta regla y sus respuestas? BOb deja de evaluarla." />
                </>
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
              <Respuestas lista={respuestas.filter((x) => x.text_rule_id === r.id)} puedeEditar={puedeEditar} />
              {puedeEditar && (
                <>
                  <NuevaRespuesta padre="text_rule_id" id={r.id} contactos={contactos} bots={bots} />
                  <Quitar url={`/api/bob/text-rules/${r.id}`} texto="Quitar regla" aviso="¿Quitar esta regla y sus respuestas?" />
                </>
              )}
            </li>
          ))}
        </ul>
        {puedeEditar && (
          <>
            <h3>Nueva regla de contenido</h3>
            <NuevaDeContenido alGuardar={() => router.refresh()} />
          </>
        )}
      </section>
    </>
  )
}
