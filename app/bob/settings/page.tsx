// CONFIGURACIÓN · Canales de origen: where BOb's signal COMES FROM. Each
// channel of bob.channels with the three columns the feeder joins on
// (source_key, lag_seconds, adapter_kind). admin and analyst declare and edit;
// a viewer reads. Read as bob_app under the box's org; `config` is never read.
// Where alerts are SENT (notification_channels) is another thing.
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { BobConfigError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { readChannelSources, type ChannelSourcesRead } from '@/lib/bob/channel-sources-db.ts'
import { Forbidden, ReadError, Unavailable } from '../screen-parts'
import { SettingsView } from './view'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  let read: ChannelSourcesRead
  try {
    read = await readChannelSources(boxOrgId())
  } catch (e) {
    if (!(e instanceof BobConfigError)) console.error('bob/settings: read failed', e)
    return <ReadError label="Configuración" message={e instanceof BobConfigError && a === 'technical' ? e.message : 'No se pudieron leer los canales. Vuelve a intentarlo en un momento.'} />
  }
  return <SettingsView a={a} canEdit={gate.role === 'admin' || gate.role === 'analyst'} read={read} />
}
