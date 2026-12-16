// POST /api/bob/text-rules — a content rule (Temas, Acciones, Preguntas, Palabras).
// BOb does not evaluate these yet; the rule is kept and shown.
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { createReglaContenido } from '@/lib/bob/tablero-ajustes-db.ts'
import { leerReglaContenido } from '@/lib/bob/tablero-ajustes.ts'

export async function POST(request: Request) {
  return writeRoute(request, async (orgId, body) => {
    const r = leerReglaContenido(body)
    if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 400 })
    return Response.json({ ok: true, id: await createReglaContenido(orgId, r.regla) })
  })
}
