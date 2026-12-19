// «Último ciclo de evaluación» for Umbrales. When nobody has evaluated, the
// section says so instead of reading as «all in order».
import { cycleLine, cycleNeverNote, type EvaluationCycle } from '@/lib/bob/evaluation-cycle.ts'
import styles from './tablero.module.css'

export function CycleLine({ cycle }: { cycle: EvaluationCycle }) {
  const note = cycleNeverNote(cycle)
  return (
    <p className={styles.nota}>
      {cycleLine(cycle)}
      {note ? <><br />{note}</> : null}
    </p>
  )
}
