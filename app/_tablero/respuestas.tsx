// The Responses accordion of a threshold: what fires when it is crossed.
import { LevelEditor } from '../bob/thresholds/threshold-editor'
import type { ResponseLevelRow } from '@/lib/bob/thresholds-db.ts'
import styles from './tablero.module.css'

const TIPO: Record<string, string> = { alert: 'alerta', alarm: 'alarma', action: 'acción' }

export function Respuestas({ lista, puedeEditar, duracion }: { lista: ResponseLevelRow[]; puedeEditar: boolean; duracion: boolean }) {
  return (
    <details open className={styles.acordeon}>
      <summary>Respuestas</summary>
      <p className={styles.nota}>Alerta, alarma o acción cuando se cruza el límite.</p>
      {lista.length === 0 && <p className={styles.nota}>Sin respuestas: el límite se pinta, pero no avisa a nadie.</p>}
      {lista.map((r) => (
        <div key={r.id} className={styles.respuesta}>
          <p><b>{TIPO[r.type] ?? r.type}</b> {r.name}</p>
          {puedeEditar && <details><summary>Nivel</summary><LevelEditor responseId={r.id} level={r.trigger_level} sustained={r.sustained_for_seconds} duration={duracion} /></details>}
        </div>
      ))}
    </details>
  )
}
