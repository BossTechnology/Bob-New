// POST /api/bob/responses — a response (alert, alarm or action) hung from a
// threshold, an anomaly rule or a content rule. Its level is set afterwards
// with PUT /api/bob/responses/:id/level. What the base refuses (an action with
// no AutoBotz, a name of the wrong shape) is answered as the base said it.
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { createRespuesta } from '@/lib/bob/tablero-ajustes-db.ts'
import { leerRespuesta } from '@/lib/bob/tablero-ajustes.ts'

export async function POST(request: Request) {
  return writeRoute(request, async (orgId, body) => {
    const r = leerRespuesta(body)
    if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 400 })
    const id = await createRespuesta(orgId, r.respuesta)
    if (!id) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    return Response.json({ ok: true, id })
  })
}
