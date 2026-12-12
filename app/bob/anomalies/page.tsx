// ANOMALÍAS (Slice 8, phase 1): the detections of Flink, shown beside the
// cycle's alerts and never evaluated. Read only: this page has no write
// handler. Read as bob_app under the box's org; the base decides whether the
// source is absent.
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor, readError } from '@/lib/bob/screen-copy.ts'
import { BobConfigError, UnknownChannelError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readAnomaliesScreen, type AnomaliesScreen } from '@/lib/bob/anomalies-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { AnomaliesView } from './view'

export const dynamic = 'force-dynamic'

type Search = Promise<{ from?: string; to?: string; channel?: string; range?: string; tz?: string }>

export default async function AnomaliesPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams
  let read: AnomaliesScreen
  try {
    read = await readAnomaliesScreen(boxOrgId(), q)
  } catch (e) {
    if (e instanceof UnknownChannelError) notFound()
    if (!(e instanceof BobConfigError)) console.error('bob/anomalies: read failed', e)
    const err = readError('anomalies', a, e instanceof BobConfigError ? e.message : null)
    return <ReadError label={err.label} message={err.message} />
  }
  return <AnomaliesView a={a} read={read} currentChannel={q.channel} />
}
