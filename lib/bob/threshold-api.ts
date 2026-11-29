// The write routes of the threshold screens (/api/bob/thresholds,
// /api/bob/responses). The same gate as the screens: in the box the session and
// the role (admin or analyst write; a viewer reads), outside it only where the
// screens are on. What the base refuses is answered as the base said it
// (dbRefusal): the floors, the shape of peak_windows, the side of trigger_level.
import { requireAuth } from '../auth.ts'
import { ApiError, handle } from '../api-response.ts'
import { screensEnabled } from './screen-gate.ts'
import { dbRefusal } from './thresholds.ts'
import { ResponseNotFoundError } from './thresholds-db.ts'

export async function writeRoute(
  request: Request, run: (orgId: string, body: unknown) => Promise<Response>,
): Promise<Response> {
  if (!screensEnabled()) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
  try {
    const { org_id } = await requireAuth(['admin', 'analyst'])
    const body = await request.json().catch(() => null)
    return await run(org_id, body)
  } catch (e) {
    if (e instanceof ResponseNotFoundError) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    if (!(e instanceof ApiError)) {
      const refusal = dbRefusal(e)
      if (refusal) return Response.json({ ok: false, error: refusal.error }, { status: refusal.status })
    }
    return handle(e)
  }
}
