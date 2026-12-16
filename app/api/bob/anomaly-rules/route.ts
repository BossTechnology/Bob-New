// POST /api/bob/anomaly-rules — a rule the anomaly evaluator reads. Not
// /api/config/anomalies, whose rows are the demo form's and stay disabled.
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { createRegla } from '@/lib/bob/tablero-ajustes-db.ts'
import { leerRegla } from '@/lib/bob/tablero-ajustes.ts'

export async function POST(request: Request) {
  return writeRoute(request, async (orgId, body) => {
    const r = leerRegla(body)
    if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 400 })
    return Response.json({ ok: true, id: await createRegla(orgId, r.regla) })
  })
}
