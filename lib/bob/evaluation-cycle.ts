// When the evaluator last ran, for Alertas and Umbrales. Nothing here writes:
// bob.evaluation_state is read as bob_app under the org claim. Without a
// timer on the box nobody evaluates and both screens come out empty; an empty
// screen must not read as «all in order», so the screen says when the last
// cycle was, or that there was none. Absent is not zero.
import type { PoolClient } from 'pg'

export type EvaluationCycle = {
  // max(last_bucket_evaluated); null when nothing was ever evaluated.
  last: Date | null
  // The base's clock, so the age does not depend on the web server's.
  now: Date
}

export async function readEvaluationCycle(db: PoolClient): Promise<EvaluationCycle> {
  const { rows } = await db.query(`SELECT max(last_bucket_evaluated) AS last, now() AS now FROM bob.evaluation_state`)
  return { last: (rows[0]?.last as Date | null) ?? null, now: rows[0].now as Date }
}

export function cycleAge(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  if (min < 60 * 24) return `${Math.floor(min / 60)} h`
  return `${Math.floor(min / (60 * 24))} d`
}

export function cycleLine(c: EvaluationCycle): string {
  return `Último ciclo de evaluación: ${c.last ? `hace ${cycleAge(c.now.getTime() - c.last.getTime())}` : 'nunca'}`
}

// Only when nothing was ever evaluated.
export function cycleNeverNote(c: EvaluationCycle): string | null {
  return c.last ? null : 'Nadie ha evaluado todavía: que no haya alertas ni estados no significa que todo esté en orden.'
}
