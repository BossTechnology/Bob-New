// PUT /api/bob/channels/:id — the lag, the adapter and, when it is sent, the
// source_key of one source channel of the box's org. admin only; the key of
// a channel that already receives data is locked (409). A
// channel of another org is a 404 (RLS hides it); SR-1 refuses with a 409.
import { NextRequest } from 'next/server'
import { badReq, ok } from '@/lib/api-response'
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { updateChannelSource } from '@/lib/bob/channel-sources-db.ts'
import { parseChannelPatch } from '@/lib/bob/channel-sources.ts'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  return writeRoute(request, async (orgId, body) => {
    if (!UUID.test(id)) return badReq('Invalid channel')
    const parsed = parseChannelPatch(body)
    if (!parsed.ok) return badReq(parsed.error)
    return ok(await updateChannelSource(orgId, id, parsed.value))
  }, { adminOnly: true })
}
