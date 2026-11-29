// PUT /api/bob/sentiment/weight — the organization's mechanical weight, the
// share of MECA in the read-time blend of ORGA and MECA (Slice 4, U1). Blank
// is NULL: no blend. admin and analyst; a viewer reads. The range is the
// base's CHECK: it answers 422 with its own message.
import { NextRequest } from 'next/server'
import { ok, badReq } from '@/lib/api-response'
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { saveSentimentWeight } from '@/lib/bob/sentiment-db.ts'
import { parseWeight } from '@/lib/bob/sentiment.ts'

export const dynamic = 'force-dynamic'

export async function PUT(request: NextRequest) {
  return writeRoute(request, async (orgId, body) => {
    const parsed = parseWeight(body)
    if (!parsed.ok) return badReq(parsed.error)
    return ok(await saveSentimentWeight(orgId, parsed.value))
  })
}
