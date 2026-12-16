// RENDIMIENTO: Disponibles, response time and quality, then the counts with
// their share per actor. The AI column wears the demo's frame.
import type { RendimientoRow, VisibleActor } from '@/lib/bob/tablero.ts'
import { Icono } from './barra'
import { Cifra } from './cifra'
import styles from './tablero.module.css'

const ACTORS: { id: VisibleActor; icon: string; name: string }[] = [
  { id: 'user', icon: '/tablero/actor-usuario.png', name: 'Usuario' },
  { id: 'asa', icon: '/tablero/actor-asa.png', name: 'Agente IA' },
  { id: 'human', icon: '/tablero/actor-agente.png', name: 'Agente humano' },
]

export function Rendimiento({ rows }: { rows: RendimientoRow[] }) {
  return (
    <div className={styles.rendimiento} role="table" aria-label="Rendimiento">
      <div className={styles.filaCabeza} role="row">
        <h3 className={styles.titulo} role="columnheader">Stats</h3>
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
            {r.label}
          </span>
          {r.total.tone !== 'empty' && <span className={styles.total} role="cell"><Cifra p={r.total} /></span>}
          {ACTORS.map((a, i) => (
            <span
              key={a.id} role="cell" data-actor={a.id}
              className={a.id === 'asa' ? styles.parteIA : styles.parte} style={{ gridColumn: 4 + i }}
            >
              <Cifra p={r.cells[a.id]} />
            </span>
          ))}
        </div>
      ))}
      <span className={styles.marcoIA} aria-hidden="true" />
    </div>
  )
}
