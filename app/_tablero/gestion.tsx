'use client'
// Create and delete from the board: a button that removes one row and a form
// that adds a response. Both send JSON to the /api/bob write routes and show
// the route's own message when the base or the gate refuses.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { TIPOS_DE_RESPUESTA, type PadreDeRespuesta } from '@/lib/bob/tablero-ajustes.ts'
import { escribir } from './escribir'
import styles from './tablero.module.css'

export function Quitar({ url, texto = 'Quitar', aviso }: { url: string; texto?: string; aviso: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  return (
    <span className={styles.botones}>
      <button
        type="button"
        disabled={ocupado}
        onClick={async () => {
          if (!window.confirm(aviso)) return
          setOcupado(true)
          const fallo = await escribir(url, 'DELETE')
          setOcupado(false)
          setError(fallo)
          if (!fallo) router.refresh()
        }}
      >{texto}</button>
      {error && <span className={styles.error} role="alert">{error}</span>}
    </span>
  )
}

export type OpcionContacto = { id: string; label: string }
export type OpcionBot = { id: string; label: string; enabled: boolean }

export function NuevaRespuesta({ padre, id, contactos, bots }: { padre: PadreDeRespuesta; id: string; contactos: OpcionContacto[]; bots: OpcionBot[] }) {
  const router = useRouter()
  const [r, setR] = useState({ type: 'alert', name: '', subject: '', message: '', autobotz_id: '' })
  const [para, setPara] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const campo = (k: keyof typeof r) => ({ value: r[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setR({ ...r, [k]: e.target.value }) })

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    const fallo = await escribir('/api/bob/responses', 'POST', {
      [padre]: id, type: r.type, name: r.name, subject: r.subject, message: r.message, channel_ids: para,
      ...(r.type === 'action' ? { autobotz_id: r.autobotz_id } : {}),
    })
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    setR({ ...r, name: '', subject: '', message: '' })
    setPara([])
    router.refresh()
  }

  return (
    <details>
      <summary>Nueva respuesta</summary>
      <form className={styles.formulario} onSubmit={guardar}>
        <label>Tipo<select {...campo('type')}>{Object.entries(TIPOS_DE_RESPUESTA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>Nombre<input maxLength={200} {...campo('name')} /></label>
        {r.type === 'action'
          ? (
            <label>AutoBotz
              <select {...campo('autobotz_id')}>
                <option value="">Elige uno</option>
                {bots.map((b) => <option key={b.id} value={b.id}>{b.label}{b.enabled ? '' : ' (apagado)'}</option>)}
              </select>
            </label>
          )
          : (
            <>
              <label>Asunto<input maxLength={200} {...campo('subject')} /></label>
              <label>Mensaje<textarea maxLength={2000} rows={3} {...campo('message')} /></label>
              <fieldset>
                <legend>Quién se entera</legend>
                {contactos.length === 0 && <p className={styles.nota}>No hay contactos en AutoComm.</p>}
                {contactos.map((c) => (
                  <label key={c.id}>
                    <input type="checkbox" checked={para.includes(c.id)} onChange={(e) => setPara(e.target.checked ? [...para, c.id] : para.filter((x) => x !== c.id))} /> {c.label}
                  </label>
                ))}
              </fieldset>
            </>
          )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.botones}><button type="submit" disabled={ocupado || (r.type === 'action' && !r.autobotz_id)}>Agregar respuesta</button></div>
      </form>
    </details>
  )
}
