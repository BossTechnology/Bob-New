'use client'
// AutoComm: the people and places a response can name. BOb keeps them; it does
// not transmit yet, so nothing here sends or says it did.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { leerDestinos, TIPOS_CONTACTO, type Contacto, type TipoContacto } from '@/lib/bob/tablero-ajustes.ts'
import styles from './tablero.module.css'

const SIN_ENVIO = 'BOb todavía no transmite avisos.'

async function escribir(url: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method, cache: 'no-store', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (res.ok) return null
    const json = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null
    return json?.error ?? `No se pudo guardar (${res.status}).`
  } catch {
    return 'No se pudo guardar: sin conexión con BOb.'
  }
}

function Formulario({ inicial, alGuardar, alCancelar }: { inicial?: Contacto; alGuardar: () => void; alCancelar?: () => void }) {
  const [tipo, setTipo] = useState<TipoContacto>((inicial?.type as TipoContacto) ?? 'email')
  const [nombre, setNombre] = useState(inicial?.label ?? '')
  const [destinos, setDestinos] = useState(inicial?.values.join('\n') ?? '')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    const d = leerDestinos(tipo, destinos)
    if (!d.ok) return setError(d.error)
    if (!nombre.trim()) return setError('Escribe un nombre.')
    setOcupado(true)
    const fallo = inicial
      ? await escribir(`/api/config/channels/${inicial.id}`, 'PUT', { label: nombre.trim(), values: d.values })
      : await escribir('/api/config/channels', 'POST', { type: tipo, label: nombre.trim(), values: d.values })
    setOcupado(false)
    setError(fallo)
    if (fallo) return
    if (!inicial) { setNombre(''); setDestinos('') }
    alGuardar()
  }

  return (
    <form className={styles.formulario} onSubmit={guardar}>
      <label>Medio
        <select value={tipo} disabled={!!inicial} onChange={(e) => setTipo(e.target.value as TipoContacto)}>
          {Object.entries(TIPOS_CONTACTO).map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
        </select>
      </label>
      <label>Nombre<input value={nombre} maxLength={200} onChange={(e) => setNombre(e.target.value)} /></label>
      <label>Destinos<textarea rows={3} value={destinos} onChange={(e) => setDestinos(e.target.value)} placeholder={tipo === 'email' ? 'persona@example.com' : tipo === 'slack' ? '#equipo' : '+57 300 000 0000'} /></label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.botones}>
        <button type="submit" disabled={ocupado}>{inicial ? 'Guardar' : 'Agregar'}</button>
        {alCancelar && <button type="button" onClick={alCancelar}>Cancelar</button>}
      </div>
    </form>
  )
}

export function AutoComm({ contactos, puedeEditar }: { contactos: Contacto[]; puedeEditar: boolean }) {
  const router = useRouter()
  const [editando, setEditando] = useState<string | null>(null)
  const [borrando, setBorrando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const listo = () => { setEditando(null); setBorrando(null); router.refresh() }

  return (
    <>
      <p className={styles.nota}>{SIN_ENVIO} Estos contactos quedan guardados para cuando lo haga.</p>
      {contactos.length === 0 && <p className={styles.nota}>No hay contactos.</p>}
      <ul className={styles.tarjetas}>
        {contactos.map((c) => (
          <li key={c.id} className={styles.tarjeta}>
            {editando === c.id
              ? <Formulario inicial={c} alGuardar={listo} alCancelar={() => setEditando(null)} />
              : (
                <>
                  <p><b>{c.label}</b> · {TIPOS_CONTACTO[c.type as TipoContacto] ?? c.type}</p>
                  <p>{c.values.join(', ') || 'Sin destinos'}</p>
                  <div className={styles.botones}>
                    <button type="button" disabled title={SIN_ENVIO}>Test</button>
                    {puedeEditar && <button type="button" onClick={() => setEditando(c.id)}>Editar</button>}
                    {puedeEditar && borrando !== c.id && <button type="button" onClick={() => setBorrando(c.id)}>Borrar</button>}
                  </div>
                  {/* CF-23: confirm in the row and say how many use it. */}
                  {borrando === c.id && (
                    <div className={styles.botones} role="alert">
                      <span>{c.usos === 0 ? 'Nadie lo usa.' : `Lo usan ${c.usos} ${c.usos === 1 ? 'respuesta' : 'respuestas'}.`} ¿Borrar?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const fallo = await escribir(`/api/config/channels/${c.id}`, 'DELETE')
                          setError(fallo)
                          if (!fallo) listo()
                        }}
                      >Sí, borrar</button>
                      <button type="button" onClick={() => setBorrando(null)}>No</button>
                    </div>
                  )}
                </>
              )}
          </li>
        ))}
      </ul>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {puedeEditar && (
        <section className={styles.bloque}>
          <h3>Nuevo contacto</h3>
          <Formulario alGuardar={listo} />
        </section>
      )}
    </>
  )
}
