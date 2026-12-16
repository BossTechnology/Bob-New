// BOB-50 wave 3: what the settings list, read as bob_app under the box's org
// claim. Writes go through the /api/config and /api/bob routes.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import type { Bot, Contacto } from './tablero-ajustes.ts'

export async function readContactos(orgId: string, source?: Pool): Promise<Contacto[]> {
  return asBobApp(orgId, async (db) => (await db.query(`
    SELECT c.id, c.type, c.label, c."values",
           (SELECT count(*)::int FROM bob.response_rules r WHERE c.id = ANY(r.channel_ids)) AS usos
      FROM bob.notification_channels c
     ORDER BY c.created_at, c.id`)).rows as Contacto[], source)
}

export async function readBots(orgId: string, source?: Pool): Promise<Bot[]> {
  return asBobApp(orgId, async (db) => (await db.query(`
    SELECT a.id, a.type, a.label, a.provider, a.reference, a.verify_state, a.verified_at, a.enabled,
           a.requires_approval, (SELECT count(*)::int FROM bob.response_rules r WHERE r.autobotz_id = a.id) AS usos
      FROM bob.autobotz a
     ORDER BY a.created_at, a.id`)).rows as Bot[], source)
}
