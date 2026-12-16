// RENDIMIENTO: Disponibles, response time and quality, then the counts with
// their share per actor. The AI column wears the demo's frame.
import type { Paint } from '@/lib/bob/screen-copy.ts'
import type { Nivel } from '@/lib/bob/tablero-alertas.ts'
import type { RendimientoRow, VisibleActor } from '@/lib/bob/tablero.ts'
import { Abre } from './abre'
import { Icono } from './barra'
import { Cifra } from './cifra'
import styles from './tablero.module.css'

const ACTORS: { id: VisibleActor; icon: string; name: string }[] = [
  { id: 'user', icon: '/tablero/actor-usuario.png', name: 'Usuario' },
  { id: 'asa', icon: '/tablero/actor-asa.png', name: 'Agente IA' },
  { id: 'human', icon: '/tablero/actor-agente.png', name: 'Agente humano' },
]

const NIVEL_TEXTO: Record<Nivel, string> = { roto: '(pasó el límite)', rapido: '(muy cerca del límite)', lento: '(cerca del límite)' }

export const Nivelada = ({ nivel, p }: { nivel?: Nivel; p: Paint }) => (
  nivel
    ? <span className={styles[nivel]} data-nivel={nivel}><Cifra p={p} /><span className={styles.oculto}> {NIVEL_TEXTO[nivel]}</span></span>
    : <Cifra p={p} />
)

// A count has people, a fleet or users behind each of its cells.
const CONTEOS = new Set(['resolved', 'abandoned', 'disambiguation', 'escalations', 'hallucinations', 'abandoned_in_queue'])

// The panel a row's name opens.
const CLAVE: Record<string, string> = { available: 'disponibles', quality: 'calidad' }

export function Rendimiento({ rows, aviso, consulta }: { rows: RendimientoRow[]; aviso?: string; consulta: string }) {
  // The card flashes once when something in it goes past its limit: the class
  // stays while it is past, so a refresh does not replay it.
  const roto = rows.some((r) => Object.values(r.nivel).includes('roto'))
  return (
    <div className={roto ? `${styles.rendimiento} ${styles.destello}` : styles.rendimiento} role="table" aria-label="Rendimiento">
      <div className={styles.filaCabeza} role="row">
        <h3 className={styles.titulo} role="columnheader">Cifras</h3>
        {ACTORS.map((a) => (
          <span key={a.id} className={styles.actor} role="columnheader" title={a.name}>
            <Icono src={a.icon} size={22} alt={a.name} />
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.id} className={`${styles.fila} ${styles[`fila_${r.id}`] ?? ''}`} role="row">
          {r.icon && <Icono src={r.icon} size={20} />}
          <span className={styles.nombre} role="rowheader">
            {r.id === 'available' && <span className={styles.punto} />}
            <Abre clave={CLAVE[r.id] ?? `metrica:${r.id}`} consulta={consulta} nombre={r.label}>{r.label}</Abre>
          </span>
          {r.total.tone !== 'empty' && <span className={styles.total} role="cell"><Nivelada nivel={r.nivel.total} p={r.total} /></span>}
          {ACTORS.map((a, i) => (
            <span
              key={a.id} role="cell" data-actor={a.id}
              className={a.id === 'asa' ? styles.parteIA : styles.parte} style={{ gridColumn: 4 + i }}
            >
              {CONTEOS.has(r.id) && r.cells[a.id].tone !== 'empty'
                ? <Abre clave={`quien:${r.id}:${a.id}`} consulta={consulta} nombre={`${r.label}, ${a.name}`}><Nivelada nivel={r.nivel[a.id]} p={r.cells[a.id]} /></Abre>
                : <Nivelada nivel={r.nivel[a.id]} p={r.cells[a.id]} />}
            </span>
          ))}
        </div>
      ))}
      <span className={styles.marcoIA} aria-hidden="true" />
      {aviso && <p className={styles.avisoUmbrales} role="status">{aviso}</p>}
    </div>
  )
}
