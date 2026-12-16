// BOB-50 wave 3: what the settings list, read as bob_app under the box's org
// claim. Writes go through the /api/config and /api/bob routes.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import type { Bot, Contacto, NuevaRegla, ReglaAnomalia, ReglaContenido } from './tablero-ajustes.ts'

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

export async function readReglas(orgId: string, source?: Pool): Promise<{ anomalias: ReglaAnomalia[]; contenido: ReglaContenido[] }> {
  return asBobApp(orgId, async (db) => ({
    anomalias: (await db.query(`
      SELECT id, metric_id, name, enabled, method IS NOT NULL AS completa, direction,
             deviation::float8 AS deviation, baseline_days, seasonality
        FROM bob.anomaly_rules
       ORDER BY created_at, id`)).rows as ReglaAnomalia[],
    contenido: (await db.query(`
      SELECT id, metric_id, name, condition, value FROM bob.text_rules ORDER BY created_at, id`)).rows as ReglaContenido[],
  }), source)
}

// A rule the evaluator reads: robust_z, company scope, the minimum sample the
// base allows. Every limit is the base's and throws.
export async function createRegla(orgId: string, r: NuevaRegla, source?: Pool): Promise<string> {
  return asBobApp(orgId, async (db) => (await db.query(`
    INSERT INTO bob.anomaly_rules
      (org_id, metric_id, name, method, deviation, direction, seasonality, baseline_days, min_baseline_n, enabled)
    VALUES ($1, $2, $3, 'robust_z', $4, $5, $6, $7, 12, true)
    RETURNING id`,
  [orgId, r.metric_id, r.name, r.deviation, r.direction, r.seasonality, r.baseline_days])).rows[0].id as string,
  source, { write: true })
}

// Only a complete rule can be turned on; an old one from the demo's form cannot.
export async function setReglaActiva(orgId: string, id: string, enabled: boolean, source?: Pool): Promise<boolean> {
  return asBobApp(orgId, async (db) => (await db.query(
    'UPDATE bob.anomaly_rules SET enabled = $2 WHERE id = $1 AND method IS NOT NULL', [id, enabled])).rowCount === 1,
  source, { write: true })
}

export async function readOrganizacion(orgId: string, source?: Pool): Promise<string | null> {
  return asBobApp(orgId, async (db) => (await db.query(
    'SELECT name FROM bob.organizations WHERE id = $1', [orgId])).rows[0]?.name ?? null, source)
}
