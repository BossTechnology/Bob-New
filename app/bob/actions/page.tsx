// ACCIONES: the outbox, read only. BOb writes intentions and never transmits
// them; this page lists them with the alert that caused each. No write handler.
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readActions } from '@/lib/bob/actions-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { ActionsView } from './view'

export const dynamic = 'force-dynamic'

export default async function ActionsPage() {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  let read: Awaited<ReturnType<typeof readActions>>
  try {
    read = await readActions(boxOrgId())
  } catch (e) {
    console.error('bob/actions: read failed', e)
    return <ReadError label="Acciones" message="No se pudieron leer las acciones. Vuelve a intentarlo en un momento." />
  }
  return <ActionsView a={a} actions={read.actions} truncated={read.truncated} />
}
