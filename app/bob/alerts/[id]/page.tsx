// One alert: its bucket clock, the durations its threshold runs on, its
// intentions (suppressed ones with their reason) and the history of its subject.
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readAlertDetail, type AlertDetail } from '@/lib/bob/alerts-db.ts'
import { Forbidden, ReadError, Unavailable } from '../../screen-parts'
import { AlertDetailView } from '../view'

export const dynamic = 'force-dynamic'

export default async function AlertPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const { id } = await params
  let d: AlertDetail | null
  try {
    d = await readAlertDetail(boxOrgId(), id)
  } catch (e) {
    console.error('bob/alerts: read failed', e)
    return <ReadError label="Alertas" message="No se pudo leer la alerta. Vuelve a intentarlo en un momento." />
  }
  if (!d) notFound()
  return <AlertDetailView a={a} d={d} />
}
