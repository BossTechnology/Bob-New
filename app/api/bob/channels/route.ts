// POST /api/bob/channels — declare a source channel in bob.channels: type,
// name, source_key, lag_seconds and adapter_kind (Configuración · Canales de
// origen). admin only. SR-1 is checked in the same transaction; a
// refusal is a 409 with its reason. Not /api/config/channels, which is where
// alerts are sent (notification_channels).
import { NextRequest } from 'next/server'
import { badReq, created } from '@/lib/api-response'
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { createChannelSource } from '@/lib/bob/channel-sources-db.ts'
import { parseNewChannel } from '@/lib/bob/channel-sources.ts'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  return writeRoute(request, async (orgId, body) => {
    const parsed = parseNewChannel(body)
    if (!parsed.ok) return badReq(parsed.error)
    return created(await createChannelSource(orgId, parsed.value))
  }, { adminOnly: true })
}
