// BOB-50 wave 3: what the settings list, read as bob_app under the box's org
// claim. Writes go through the /api/config and /api/bob routes.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import type {
  Bot, Contacto, NuevaRegla, NuevaReglaContenido, NuevaRespuesta, PadreDeRespuesta, ReglaAnomalia, ReglaContenido, RespuestaFila,
} from './tablero-ajustes.ts'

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

// ── Create, edit and delete (BOB-50 wave 5, P3) ─────────────────────────────
// As bob_app under the org claim; RLS limits every statement to the box's
// organization. The foreign keys of a response do not look at the org, so the
// parent and the contacts are checked here, under RLS, in the same statement.

export async function readReglasDeContenido(orgId: string, tema: string, source?: Pool): Promise<ReglaContenido[]> {
  return asBobApp(orgId, async (db) => (await db.query(`
    SELECT id, metric_id, name, condition, value FROM bob.text_rules WHERE metric_id = $1 ORDER BY created_at, id`, [tema])).rows as ReglaContenido[], source)
}

// The responses of thresholds and content rules, with who they tell.
export async function readRespuestas(orgId: string, source?: Pool): Promise<RespuestaFila[]> {
  return asBobApp(orgId, async (db) => (await db.query(`
    SELECT id, threshold_id, text_rule_id, type, name, channel_ids, subject, message,
           trigger_level::float8 AS trigger_level, sustained_for_seconds
      FROM bob.response_rules
     WHERE threshold_id IS NOT NULL OR text_rule_id IS NOT NULL
     ORDER BY created_at, id`)).rows as RespuestaFila[], source)
}

export async function createReglaContenido(orgId: string, r: NuevaReglaContenido, source?: Pool): Promise<string> {
  return asBobApp(orgId, async (db) => (await db.query(`
    INSERT INTO bob.text_rules (org_id, metric_id, name, condition, value)
    VALUES ($1, $2, $3, $4, $5) RETURNING id`, [orgId, r.metric_id, r.name, r.condition, r.value])).rows[0].id as string,
  source, { write: true })
}

export async function updateReglaContenido(orgId: string, id: string, r: NuevaReglaContenido, source?: Pool): Promise<boolean> {
  return asBobApp(orgId, async (db) => (await db.query(`
    UPDATE bob.text_rules SET name = $3, condition = $4, value = $5 WHERE id = $1 AND org_id = $2 AND metric_id = $6`,
  [id, orgId, r.name, r.condition, r.value, r.metric_id])).rowCount === 1, source, { write: true })
}

export async function deleteReglaContenido(orgId: string, id: string, source?: Pool): Promise<boolean> {
  return asBobApp(orgId, async (db) => (await db.query(
    'DELETE FROM bob.text_rules WHERE id = $1 AND org_id = $2', [id, orgId])).rowCount === 1, source, { write: true })
}

const TABLA_PADRE: Record<PadreDeRespuesta, string> = { threshold_id: 'bob.threshold_configs', text_rule_id: 'bob.text_rules' }

// null: the parent or one of the contacts is not this organization's.
export async function createRespuesta(orgId: string, r: NuevaRespuesta, source?: Pool): Promise<string | null> {
  return asBobApp(orgId, async (db) => {
    const parent = (k: PadreDeRespuesta) => (r.parent === k ? r.parent_id : null)
    const { rows } = await db.query(`
      INSERT INTO bob.response_rules
        (org_id, threshold_id, text_rule_id, type, name, channel_ids, subject, message, autobotz_id)
      SELECT $1, $2::uuid, $3::uuid, $4, $5, $6::uuid[], $7, $8, $9::uuid
       WHERE EXISTS (SELECT 1 FROM ${TABLA_PADRE[r.parent]} p WHERE p.id = $10::uuid AND p.org_id = $1)
         AND (SELECT count(*) FROM bob.notification_channels c WHERE c.id = ANY($6::uuid[]) AND c.org_id = $1) = cardinality($6::uuid[])
      RETURNING id`,
    [orgId, parent('threshold_id'), parent('text_rule_id'), r.type, r.name, r.channel_ids,
      r.subject, r.message, r.autobotz_id, r.parent_id])
    return (rows[0]?.id as string | undefined) ?? null
  }, source, { write: true })
}

export async function deleteRespuesta(orgId: string, id: string, source?: Pool): Promise<boolean> {
  return asBobApp(orgId, async (db) => (await db.query(
    'DELETE FROM bob.response_rules WHERE id = $1 AND org_id = $2', [id, orgId])).rowCount === 1, source, { write: true })
}
