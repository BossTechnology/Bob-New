'use client'
// The Responses accordion, as the demo draws it: a «+ Respuesta» button that
// opens Alerta / Alarma / Acción, the form (Enviar a, Asunto, Plantilla del
// mensaje, Guardar / Cancelar) and one row per response with its ×.
//
// Every contact of the box is company-wide (bob.notification_channels has no
// narrower scope), so an alarm offers the same list an alert does.
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { TIPOS_DE_RESPUESTA, type PadreDeRespuesta, type RespuestaFila } from '@/lib/bob/tablero-ajustes.ts'
import { LevelEditor } from '../bob/thresholds/threshold-editor'
import { escribir } from './escribir'
import { Quitar } from './quitar'
import styles from './tablero.module.css'

export type OpcionContacto = { id: string; type: string; label: string }
export type OpcionBot = { id: string; label: string; enabled: boolean }

const ICONO: Record<string, string> = { alert: '⚠', alarm: '🔔', action: '⚡' }
const TIPO: Record<string, string> = { alert: 'alerta', alarm: 'alarma', action: 'acción' }
const MEDIO: Record<string, string> = { email: '✉', sms: '📱', call: '📞', slack: '#' }

const SUGERENCIA_ASUNTO = 'Alerta: se superó el límite de {{metrica}}'
const SUGERENCIA_MENSAJE = '{{metrica}} está en {{valor}} (límite: {{limite}}). Requiere atención inmediata.'

export function Nueva({ tipo, padre, padreId, contactos, bots, cerrar, guardada }: {
  tipo: keyof typeof TIPOS_DE_RESPUESTA; padre: PadreDeRespuesta; padreId: string
  contactos: OpcionContacto[]; bots: OpcionBot[]; cerrar: () => void
  // Called once the base has it, for the «Respuesta guardada» notice.
  guardada?: () => void
}) {
  const router = useRouter()
  const [para, setPara] = useState<string[]>([])
  const [asunto, setAsunto] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [bot, setBot] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function guardar() {
    setOcupado(true)
    const fallo = await escribir('/api/bob/responses', 'POST', {
      [padre]: padreId, type: tipo, name: '', ...(tipo === 'action' ? { autobotz_id: bot } : { channel_ids: para, subject: asunto, message: mensaje }),
    })
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    cerrar()
    guardada?.()
    router.refresh()
  }

  return (
    <div className={styles.respuesta}>
      <div className={styles.filaRespuesta}>
        <span aria-hidden="true">{ICONO[tipo]}</span> <b>{TIPO[tipo]}</b>
        <span className={styles.asunto}>{asunto || TIPO[tipo]}</span>
        <button type="button" className={styles.equis} aria-label={`Descartar ${TIPO[tipo]}`} onClick={cerrar}>×</button>
      </div>
      <div className={styles.cuerpoNueva}>
        {tipo === 'action' ? (
          <label className={styles.campo}>AutoBotz
            <select value={bot} onChange={(e) => setBot(e.target.value)}>
              <option value="">Elige uno</option>
              {bots.map((b) => <option key={b.id} value={b.id}>{b.label}{b.enabled ? '' : ' (apagado)'}</option>)}
            </select>
          </label>
        ) : (
          <>
            <p className={styles.etiqueta}>Enviar a:</p>
            {contactos.length === 0 && <p className={styles.nota}>No hay contactos en AutoComm.</p>}
            {contactos.map((c) => (
              <label key={c.id} className={styles.contacto}>
                <input type="checkbox" checked={para.includes(c.id)} onChange={(e) => setPara(e.target.checked ? [...para, c.id] : para.filter((x) => x !== c.id))} />
                {MEDIO[c.type] ?? ''} {c.label} <span className={styles.sello}>EMPRESA</span>
              </label>
            ))}
            <label className={styles.campo}>Asunto
              <input maxLength={200} value={asunto} placeholder={SUGERENCIA_ASUNTO} onChange={(e) => setAsunto(e.target.value)} />
            </label>
            <label className={styles.campo}>Plantilla del mensaje
              <textarea maxLength={2000} rows={3} value={mensaje} placeholder={SUGERENCIA_MENSAJE} onChange={(e) => setMensaje(e.target.value)} />
            </label>
          </>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.botones}>
          <button type="button" className={styles.negro} disabled={ocupado || (tipo === 'action' && !bot)} onClick={guardar}>Guardar</button>
          <button type="button" onClick={cerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

export function Respuestas({ lista, padre, padreId, puedeEditar, contactos, bots, duracion, conNivel = false, titulo = true }: {
  lista: RespuestaFila[]; padre: PadreDeRespuesta; padreId: string; puedeEditar: boolean
  contactos: OpcionContacto[]; bots: OpcionBot[]
  // The threshold's responses carry a level (when they fire and for how long).
  duracion?: boolean; conNivel?: boolean; titulo?: boolean
}) {
  const [menu, setMenu] = useState(false)
  const [nueva, setNueva] = useState<keyof typeof TIPOS_DE_RESPUESTA | null>(null)
  // The demo's «Respuesta guardada» at the foot of the screen, for 2.4 s from the last save.
  const [aviso, setAviso] = useState(0)
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(0), 2400)
    return () => clearTimeout(t)
  }, [aviso])
  const nombre = (id: string) => contactos.find((c) => c.id === id)
  const cuerpo = (
    <>
      <div className={styles.cabezaRespuestas}>
        <p className={styles.nota}>{titulo ? 'Alerta, alarma o acción cuando se cruza el límite.' : lista.length === 0 ? 'Sin respuestas.' : ''}</p>
        {puedeEditar && <div className={styles.botones}><button type="button" onClick={() => { setMenu(!menu); setNueva(null) }}>+ Respuesta</button></div>}
      </div>
      {menu && !nueva && (
        <div className={styles.botones}>
          {(Object.keys(TIPOS_DE_RESPUESTA) as (keyof typeof TIPOS_DE_RESPUESTA)[]).map((k) => (
            <button key={k} type="button" onClick={() => setNueva(k)}>{ICONO[k]} {TIPOS_DE_RESPUESTA[k]}</button>
          ))}
          <button type="button" onClick={() => setMenu(false)}>Cancelar</button>
        </div>
      )}
      {nueva && <Nueva tipo={nueva} padre={padre} padreId={padreId} contactos={contactos} bots={bots} cerrar={() => { setNueva(null); setMenu(false) }} guardada={() => setAviso((n) => n + 1)} />}
      {aviso > 0 && <div className={styles.avisoGuardado} role="status">Respuesta guardada</div>}
      {lista.map((r) => (
        <div key={r.id} className={styles.respuesta}>
          <div className={styles.filaRespuesta}>
            <span aria-hidden="true">{ICONO[r.type]}</span> <b>{TIPO[r.type] ?? r.type}</b>
            <span className={styles.asunto}>{r.name || r.subject}</span>
            <span className={styles.chips}>
              {r.channel_ids.map((id) => <span key={id} className={styles.chip}>{MEDIO[nombre(id)?.type ?? ''] ?? ''} {nombre(id)?.label ?? 'Contacto'}</span>)}
            </span>
            {puedeEditar && <Quitar url={`/api/bob/responses/${r.id}`} que={TIPO[r.type] ?? 'respuesta'} />}
          </div>
          {conNivel && puedeEditar && (
            <details><summary>Nivel</summary><LevelEditor responseId={r.id} level={r.trigger_level} sustained={r.sustained_for_seconds} duration={duracion} /></details>
          )}
        </div>
      ))}
    </>
  )
  return titulo
    ? <details open className={styles.acordeon}><summary>Respuestas</summary>{cuerpo}</details>
    : <div className={styles.bloqueRespuestas}><p className={styles.etiquetaRegla}>Respuestas</p>{cuerpo}</div>
}
