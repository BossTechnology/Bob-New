// DELETE /api/bob/responses/:id — remove a response.
import { writeRoute } from '@/lib/bob/threshold-api.ts'
import { deleteRespuesta } from '@/lib/bob/tablero-ajustes-db.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return writeRoute(request, async (orgId) => {
    if (!UUID.test(id)) return Response.json({ ok: false, error: 'Solicitud no válida.' }, { status: 400 })
    if (!await deleteRespuesta(orgId, id)) return Response.json({ ok: false, error: 'Not found' }, { status: 404 })
    return Response.json({ ok: true })
  })
}
