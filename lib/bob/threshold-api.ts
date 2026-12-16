// The write routes of the threshold screens (/api/bob/thresholds,
// /api/bob/responses). The same gate as the screens: in the box the session and
// the role (admin or analyst write; a viewer reads), outside it only where the
// screens are on. What the base refuses is answered as the base said it
// (dbRefusal): the floors, the shape of peak_windows, the side of trigger_level.
import { requireAuth } from '../auth.ts'
import { ApiError, handle } from '../api-response.ts'
import { screensEnabled } from './screen-gate.ts'
import { dbRefusal } from './thresholds.ts'
import { PeakUnsupportedError, ResponseNotFoundError } from './thresholds-db.ts'

// adminOnly narrows the gate after it, never widens it: the source channels
// (Configuración) are admin's (proposal of the harness, 2026-12-01).
export async function writeRoute(
  request: Request, run: (orgId: string, body: unknown) => Promise<Response>,
  { adminOnly = false }: { adminOnly?: boolean } = {},
): Promise<Response> {
  if (!screensEnabled()) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
  try {
    const { org_id, role } = await requireAuth(['admin', 'analyst'])
    if (adminOnly && role !== 'admin') throw new ApiError(403, `Role ${role} is not permitted for this endpoint`)
    const body = await request.json().catch(() => null)
    return await run(org_id, body)
  } catch (e) {
    if (e instanceof ResponseNotFoundError) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    if (e instanceof PeakUnsupportedError) return Response.json({ ok: false, error: e.message }, { status: 422 })
    if (!(e instanceof ApiError)) {
      const refusal = dbRefusal(e)
      if (refusal) return Response.json({ ok: false, error: refusal.error }, { status: refusal.status })
    }
    return handle(e)
  }
}
