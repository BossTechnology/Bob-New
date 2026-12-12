// ALERTAS (Slice 5): the list. Fired, escalated, recovered and suppressed,
// newest bucket first. Read only: the evaluator writes alerts, never this page.
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readAlerts, type FilterKind } from '@/lib/bob/alerts-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { AlertsListView, FILTERS } from './view'

export const dynamic = 'force-dynamic'

type Search = Promise<{ kind?: string }>

export default async function AlertsPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams
  // Only the four kinds; anything else is the whole list.
  const kind = FILTERS.map(([k]) => k).find((k) => k !== undefined && k === q.kind) as FilterKind | undefined
  let read: Awaited<ReturnType<typeof readAlerts>>
  try {
    read = await readAlerts(boxOrgId(), { kind })
  } catch (e) {
    console.error('bob/alerts: read failed', e)
    return <ReadError label="Alertas" message="No se pudieron leer las alertas. Vuelve a intentarlo en un momento." />
  }
  return <AlertsListView a={a} alerts={read.alerts} truncated={read.truncated} filter={kind} cycle={read.cycle} />
}
