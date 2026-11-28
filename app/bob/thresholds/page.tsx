// UMBRALES (Slice 5): limits, cooldown, escalation and recovery per metric, the
// status of every subject, and the level of each response. admin and analyst
// edit; a viewer reads. Read as bob_app under the box's org; the base decides.
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { BobConfigError, UnknownChannelError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readThresholdsScreen, type ThresholdsScreen } from '@/lib/bob/thresholds-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { ThresholdsView } from './view'

export const dynamic = 'force-dynamic'

type Search = Promise<{ from?: string; to?: string; channel?: string }>

export default async function ThresholdsPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams
  let read: ThresholdsScreen
  try {
    read = await readThresholdsScreen(boxOrgId(), q)
  } catch (e) {
    if (e instanceof UnknownChannelError) notFound()
    if (!(e instanceof BobConfigError)) console.error('bob/thresholds: read failed', e)
    return <ReadError label="Umbrales" message={e instanceof BobConfigError && a === 'technical' ? e.message : 'No se pudieron leer los umbrales. Vuelve a intentarlo en un momento.'} />
  }
  return <ThresholdsView a={a} canEdit={gate.role === 'admin' || gate.role === 'analyst'} read={read} currentChannel={q.channel} />
}
