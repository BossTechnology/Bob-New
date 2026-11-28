// PUT /api/bob/responses/:id/level — the level a response fires at and how long
// the breach must be sustained (Slice 5, spec §3). admin and analyst. Which side
// of the bound the level may sit on, and the 300 s floor, are the base's.
import { NextRequest } from 'next/server'
import { ok, badReq } from '@/lib/api-response'
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { saveResponseLevel } from '@/lib/bob/thresholds-db.ts'
import { parseLevelBody } from '@/lib/bob/thresholds.ts'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  return writeRoute(request, async (orgId, body) => {
    if (!UUID.test(id)) return badReq('Invalid response')
    const parsed = parseLevelBody(body)
    if (!parsed.ok) return badReq(parsed.error)
    return ok(await saveResponseLevel(orgId, id, parsed.level))
  })
}
