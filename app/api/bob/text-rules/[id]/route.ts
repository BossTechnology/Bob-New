// PUT /api/bob/text-rules/:id — edit a content rule (name, condition, value).
// DELETE — remove it (its responses go with it).
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { deleteReglaContenido, updateReglaContenido } from '@/lib/bob/tablero-ajustes-db.ts'
import { leerReglaContenido } from '@/lib/bob/tablero-ajustes.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return writeRoute(request, async (orgId, body) => {
    if (!UUID.test(id)) return Response.json({ ok: false, error: 'Solicitud no válida.' }, { status: 400 })
    const r = leerReglaContenido(body)
    if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 400 })
    if (!await updateReglaContenido(orgId, id, r.regla)) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    return Response.json({ ok: true })
  })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return writeRoute(request, async (orgId) => {
    if (!UUID.test(id)) return Response.json({ ok: false, error: 'Solicitud no válida.' }, { status: 400 })
    if (!await deleteReglaContenido(orgId, id)) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    return Response.json({ ok: true })
  })
}
