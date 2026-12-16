// BOB-50 wave 3: what the settings list, read as bob_app under the box's org
// claim. Writes go through the /api/config and /api/bob routes.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import type { Contacto } from './tablero-ajustes.ts'

export async function readContactos(orgId: string, source?: Pool): Promise<Contacto[]> {
  return asBobApp(orgId, async (db) => (await db.query(`
    SELECT c.id, c.type, c.label, c."values",
           (SELECT count(*)::int FROM bob.response_rules r WHERE c.id = ANY(r.channel_ids)) AS usos
      FROM bob.notification_channels c
     ORDER BY c.created_at, c.id`)).rows as Contacto[], source)
}
