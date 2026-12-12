// «Último ciclo de evaluación» for Alertas and Umbrales. When nobody has
// evaluated, the screen says so instead of reading as «all in order».
import { cycleLine, cycleNeverNote, type EvaluationCycle } from '@/lib/bob/evaluation-cycle.ts'
import matrix from './performance/matrix.module.css'

export function CycleLine({ cycle }: { cycle: EvaluationCycle }) {
  const note = cycleNeverNote(cycle)
  return (
    <p className={matrix.meta}>
      {cycleLine(cycle)}
      {note ? <><br />{note}</> : null}
    </p>
  )
}
