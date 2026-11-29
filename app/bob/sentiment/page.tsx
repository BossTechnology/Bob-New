// SENTIMIENTO (Slice 4, BOb-engine docs/slice-4-sentiment.md): the five states
// of ORGA and MECA, the read-time blend with the organization's mechanical
// weight, and the label failures beside the distribution. admin and analyst
// edit the weight; a viewer reads. Read as bob_app under the box's org; the
// base decides every state. Nothing of D55.
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor, readError } from '@/lib/bob/screen-copy.ts'
import { BobConfigError, UnknownChannelError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readSentimentScreen, type SentimentScreen } from '@/lib/bob/sentiment-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { SentimentView } from './view'

export const dynamic = 'force-dynamic'

type Search = Promise<{ from?: string; to?: string; channel?: string; range?: string; tz?: string }>

export default async function SentimentPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams
  let read: SentimentScreen
  try {
    read = await readSentimentScreen(boxOrgId(), q)
  } catch (e) {
    if (e instanceof UnknownChannelError) notFound()
    if (!(e instanceof BobConfigError)) console.error('bob/sentiment: read failed', e)
    const err = readError('sentiment', a, e instanceof BobConfigError ? e.message : null)
    return <ReadError label={err.label} message={err.message} />
  }
  return <SentimentView a={a} canEdit={gate.role === 'admin' || gate.role === 'analyst'} read={read} currentChannel={q.channel} />
}
