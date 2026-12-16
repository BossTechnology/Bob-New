'use client'
// Content Rules, in the Configuración tab of Temas, Acciones, Preguntas and
// Palabras: «+ Regla», and per card an editable name, the kind of rule (and its
// number when it asks for one), its responses and a ×. A rule is saved when its
// fields are valid and the user leaves them; BOb does not evaluate these yet.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { CONDICIONES_DE_CONTENIDO, type ReglaContenido, type RespuestaFila } from '@/lib/bob/tablero-ajustes.ts'
import { escribir } from './escribir'
import { Quitar } from './quitar'
import { Respuestas, type OpcionBot, type OpcionContacto } from './respuestas'
import styles from './tablero.module.css'

type Condicion = keyof typeof CONDICIONES_DE_CONTENIDO
type Borrador = { name: string; condition: Condicion; value: string }

const PISTA: Record<Condicion, string> = {
  keyword: 'Palabras: queja, reembolso, error',
  ranking: 'Posición (1 es la primera)',
  frequency: 'Veces que se repite',
  newentry: '',
}

function Tarjeta({ tema, regla, respuestas, contactos, bots, puedeEditar, alGuardar }: {
  alGuardar?: () => void; tema: string; regla: ReglaContenido | null; respuestas: RespuestaFila[]; contactos: OpcionContacto[]; bots: OpcionBot[]; puedeEditar: boolean
}) {
  const router = useRouter()
  const [b, setB] = useState<Borrador>({
    name: regla?.name ?? '', condition: (regla?.condition as Condicion) ?? 'keyword', value: regla?.value ?? '',
  })
  const [error, setError] = useState<string | null>(null)
  const [nueva, setNueva] = useState(regla === null)

  async function guardar(next: Borrador) {
    // A new card waits for a name; the base and the route say the rest.
    if (!next.name.trim()) return
    const cuerpo = { metric_id: tema, ...next }
    const fallo = regla
      ? await escribir(`/api/bob/text-rules/${regla.id}`, 'PUT', cuerpo)
      : await escribir('/api/bob/text-rules', 'POST', cuerpo)
    setError(fallo)
    if (fallo) return
    if (!regla) { setNueva(false); alGuardar?.() }
    router.refresh()
  }
  const cambia = (parcial: Partial<Borrador>) => {
    const next = { ...b, ...parcial }
    setB(next)
    return next
  }
  const conValor = b.condition !== 'newentry'

  return (
    <div className={styles.reglaTarjeta}>
      <div className={styles.filaRegla}>
        <input
          aria-label="Nombre de la regla" placeholder="Nombre de la regla" maxLength={200} value={b.name} disabled={!puedeEditar}
          onChange={(e) => cambia({ name: e.target.value })} onBlur={() => void guardar(b)}
        />
        {puedeEditar && (regla
          ? <Quitar url={`/api/bob/text-rules/${regla.id}`} que={b.name || 'esta regla'} usos={respuestas.length} />
          : <button type="button" className={styles.equis} aria-label="Descartar regla" onClick={() => alGuardar?.()}>×</button>)}
      </div>
      <select
        aria-label="Tipo de regla" value={b.condition} disabled={!puedeEditar}
        onChange={(e) => { const n = cambia({ condition: e.target.value as Condicion, value: '' }); void guardar(n) }}
      >
        {Object.entries(CONDICIONES_DE_CONTENIDO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      {conValor && (
        <input
          aria-label={b.condition === 'keyword' ? 'Palabras clave' : b.condition === 'ranking' ? 'Posición' : 'Veces'}
          placeholder={PISTA[b.condition]} maxLength={200} value={b.value} disabled={!puedeEditar}
          type={b.condition === 'keyword' ? 'text' : 'number'} min={1} step={1}
          onChange={(e) => cambia({ value: e.target.value })} onBlur={() => void guardar(b)}
        />
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {regla
        ? <Respuestas lista={respuestas} padre="text_rule_id" padreId={regla.id} puedeEditar={puedeEditar} contactos={contactos} bots={bots} titulo={false} />
        : nueva && <p className={styles.nota}>Escribe el nombre para guardar la regla; luego podrás agregarle respuestas.</p>}
    </div>
  )
}

export function ReglasDeContenido({ tema, reglas, respuestas, contactos, bots, puedeEditar }: {
  tema: string; reglas: ReglaContenido[]; respuestas: RespuestaFila[]; contactos: OpcionContacto[]; bots: OpcionBot[]; puedeEditar: boolean
}) {
  const [borrador, setBorrador] = useState(false)
  return (
    <section className={styles.bloque}>
      <h3>Reglas de contenido</h3>
      <div className={styles.cabezaRespuestas}>
        <p className={styles.nota}>Vigila esta lista: palabras clave, cambios de posición y picos.</p>
        {puedeEditar && <div className={styles.botones}><button type="button" onClick={() => setBorrador(true)}>+ Regla</button></div>}
      </div>
      <p className={styles.nota}>BOb todavía no evalúa estas reglas: se guardan y se ven aquí.</p>
      {reglas.map((r) => (
        <Tarjeta key={`${r.id}:${r.name}:${r.condition}:${r.value}`} tema={tema} regla={r} respuestas={respuestas.filter((x) => x.text_rule_id === r.id)} contactos={contactos} bots={bots} puedeEditar={puedeEditar} />
      ))}
      {borrador && <Tarjeta alGuardar={() => setBorrador(false)} tema={tema} regla={null} respuestas={[]} contactos={contactos} bots={bots} puedeEditar={puedeEditar} />}
    </section>
  )
}
