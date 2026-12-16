// PUT /api/bob/thresholds/:metricId — the company-wide threshold of one metric:
// bounds, peak window and the three durations (Slice 5). admin and analyst.
// The limits are the base's: it answers 422 with its own message.
import { NextRequest } from 'next/server'
import { ok, badReq } from '@/lib/api-response'
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { saveThreshold } from '@/lib/bob/thresholds-db.ts'
import { deleteUmbral } from '@/lib/bob/tablero-ajustes-db.ts'
import { parseThresholdBody } from '@/lib/bob/thresholds.ts'

export const dynamic = 'force-dynamic'

const METRIC = /^[A-Za-z0-9_.:-]{1,64}$/

export async function PUT(request: NextRequest, ctx: { params: Promise<{ metricId: string }> }) {
  const { metricId } = await ctx.params
  return writeRoute(request, async (orgId, body) => {
    if (!METRIC.test(metricId)) return badReq('Invalid metric')
    const parsed = parseThresholdBody(body)
    if (!parsed.ok) return badReq(parsed.error)
    return ok(await saveThreshold(orgId, metricId, parsed.patch))
  })
}

// DELETE — remove the company-wide threshold of the metric; its responses go with it.
export async function DELETE(request: NextRequest, ctx: { params: Promise<{ metricId: string }> }) {
  const { metricId } = await ctx.params
  return writeRoute(request, async (orgId) => {
    if (!METRIC.test(metricId)) return badReq('Invalid metric')
    if (!await deleteUmbral(orgId, metricId)) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    return ok({ deleted: true })
  })
}
