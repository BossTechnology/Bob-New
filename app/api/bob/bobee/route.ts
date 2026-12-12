// POST /api/bob/bobee — the question to BObee's service in the box, with the
// user's JWT (BOb-engine docs/bobee-inference.md §9, BQ-4). Only the question
// is forwarded: the organization is the service's to read from the token, and
// anything else in the body is dropped. No fallback: «no disponible» is an
// answer. Admin and analyst ask; a viewer gets 403 (writeRoute, BOb-42).
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { askBobee, questionOf, type BobeeAnswer } from '@/lib/bob/bobee.ts'
import { bobeeToken } from '@/lib/bob/bobee-token.ts'
import { isBox } from '@/lib/bob/runtime.ts'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

export function POST(request: Request) {
  return writeRoute(request, async (_tenant, body) => {
    const question = questionOf(body)
    if (!question) return Response.json({ ok: false, error: 'Invalid question' }, { status: 400, headers: NO_STORE })
    // Outside the box there is no service to ask.
    const answer: BobeeAnswer = isBox() ? await askBobee(question, await bobeeToken()) : { status: 'unavailable' }
    if (answer.status === 'unauthorized') {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
    }
    return Response.json({ ok: true, data: answer }, { headers: NO_STORE })
  })
}
