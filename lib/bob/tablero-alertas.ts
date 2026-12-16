// BOB-50 1.5: what colours the matrix and counts in the header. Pure.
// «Is it breaching» is bob.bob_threshold_status's answer (subjectStatuses);
// nothing here compares a value with a limit.
import type { AlertItem } from './alerts-db.ts'
import { subjectStatuses, type StatusRow } from './thresholds.ts'

// 'roto' is past the limit; 'rapido' within 10 % of it; 'lento' within 20 %.
export type Nivel = 'roto' | 'rapido' | 'lento'
const PESO: Record<Nivel, number> = { lento: 1, rapido: 2, roto: 3 }

export const peor = (a: Nivel | undefined, b: Nivel | undefined): Nivel | undefined =>
  !a ? b : !b ? a : PESO[b] > PESO[a] ? b : a

// Counts, and durations once the engine compares their average (BOb-engine 0.2):
// before that a duration limit compares how many samples there were.
export const METRICAS_DE_CONTEO = ['resolved', 'abandoned', 'disambiguation', 'escalations', 'hallucinations', 'abandoned_in_queue']

export type Niveles = {
  // `${metric}:${actor_type}`
  celda: Map<string, Nivel>
  // A row's total wears the worst of its parts.
  fila: Map<string, Nivel>
}

export function nivelesDe(rows: StatusRow[], duraciones: string[] = []): Niveles {
  const out: Niveles = { celda: new Map(), fila: new Map() }
  for (const s of subjectStatuses(rows)) {
    if (!METRICAS_DE_CONTEO.includes(s.metric) && !duraciones.includes(s.metric)) continue
    const r = s.lastEvaluated
    const n: Nivel | undefined = !r ? undefined
      : r.status === 'breach' ? 'roto'
        : r.status === 'near' ? (r.proximity_pct === 10 ? 'rapido' : 'lento')
          : undefined
    if (!n) continue
    out.fila.set(s.metric, peor(out.fila.get(s.metric), n)!)
    if (s.actor_type) {
      const k = `${s.metric}:${s.actor_type}`
      out.celda.set(k, peor(out.celda.get(k), n)!)
    }
  }
  return out
}

// An alert is open while the newest thing written about its subject is not a
// recovery. `alerts` come newest first (alerts-db).
export function alertasAbiertas(alerts: Pick<AlertItem, 'id' | 'subject_key' | 'alert_type'>[]): number {
  const seen = new Set<string>()
  let open = 0
  for (const a of alerts) {
    const key = a.subject_key ?? a.id
    if (seen.has(key)) continue
    seen.add(key)
    if (a.alert_type !== 'recovery') open += 1
  }
  return open
}

// null: it could not be read, which is not zero. `mas`: there is more than was read.
export type Contador = { n: number; mas: boolean; que: string } | null
export type Contadores = { anomalias: Contador; alertas: Contador; alarmas: Contador; acciones: Contador }
