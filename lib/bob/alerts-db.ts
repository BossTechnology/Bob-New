// The alert list and detail (Slice 5), read as bob_app under the box's org
// claim. Read only: alert_log is written by the evaluator alone, as the
// migration owner (F-53), and this module opens read-only transactions
// (db.ts) and holds no INSERT, UPDATE or DELETE.
//
// An alert is fired, escalated or recovered by its type. It is suppressed when
// the limits (D-31, spec §8) refused its intention: the alert exists and the
// intention is an outbox row with its reason. The clock of everything here is
// the bucket's (bucket_start), never the instant the evaluator wrote the row.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import { alertKind, type AlertKind } from './thresholds.ts'
import type { Durations } from './thresholds-db.ts'
import { readEvaluationCycle, type EvaluationCycle } from './evaluation-cycle.ts'

export type AlertItem = {
  id: string
  alert_type: string
  kind: AlertKind
  severity: string | null
  metric_id: string
  metric_name: string
  value: number | null
  threshold: number | null
  channel_id: string | null
  channel_name: string | null
  actor_type: string | null
  // The clock: the sealed bucket the alert is about.
  bucket_start: Date | null
  // When the evaluator wrote it. Never the clock of a duration.
  created_at: Date
  subject_key: string | null
  threshold_id: string | null
  escalates_alert_id: string | null
  // The reasons the limits refused this alert's intentions.
  suppressed: string[]
  // value and threshold are seconds.
  duration?: boolean
}

export type FilterKind = 'fired' | 'escalated' | 'recovered' | 'suppressed'

export const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

const COLUMNS = `
  a.id, a.alert_type, a.severity, a.metric_id, a.metric_name, a.value, a.threshold, a.channel_id,
  c.display_name AS channel_name, a.actor_type, a.bucket_start, a.created_at, a.subject_key,
  a.threshold_id, a.escalates_alert_id,
  (SELECT bool_or(to_jsonb(k)->>'threshold_unit' = 'seconds') FROM bob.cell_catalog k WHERE k.metric = a.metric_id) AS duration,
  coalesce(array_agg(q.suppressed_reason ORDER BY q.created_at) FILTER (WHERE q.state = 'suppressed'), '{}') AS suppressed`

const FROM = `
  FROM bob.alert_log a
  LEFT JOIN bob.channels c ON c.id = a.channel_id
  LEFT JOIN bob.outbound_queue q ON q.alert_log_id = a.id AND q.org_id = a.org_id`

// A suppressed alert is any alert with a suppressed intention, whatever its type.
const HAS_SUPPRESSED = `bool_or(q.state = 'suppressed') IS TRUE`
const KIND_HAVING: Record<FilterKind, string> = {
  fired: `a.alert_type IN ('upper', 'lower') AND NOT (${HAS_SUPPRESSED})`,
  escalated: `a.alert_type = 'escalation' AND NOT (${HAS_SUPPRESSED})`,
  recovered: `a.alert_type = 'recovery' AND NOT (${HAS_SUPPRESSED})`,
  suppressed: HAS_SUPPRESSED,
}

type Row = Record<string, unknown> & { suppressed: string[] }

function item(r: Row): AlertItem {
  const suppressed = (r.suppressed as string[] | null) ?? []
  return {
    id: r.id as string, alert_type: r.alert_type as string,
    kind: alertKind(r.alert_type as string, suppressed.length > 0),
    severity: (r.severity as string | null) ?? null, metric_id: r.metric_id as string, metric_name: r.metric_name as string,
    value: num(r.value), threshold: num(r.threshold), channel_id: (r.channel_id as string | null) ?? null,
    channel_name: (r.channel_name as string | null) ?? null, actor_type: (r.actor_type as string | null) ?? null,
    bucket_start: (r.bucket_start as Date | null) ?? null, created_at: r.created_at as Date,
    subject_key: (r.subject_key as string | null) ?? null, threshold_id: (r.threshold_id as string | null) ?? null,
    escalates_alert_id: (r.escalates_alert_id as string | null) ?? null, suppressed,
    duration: r.duration === true,
  }
}

export async function readAlerts(
  orgId: string, o: { kind?: FilterKind; limit?: number }, source?: Pool,
): Promise<{ alerts: AlertItem[]; truncated: boolean; cycle: EvaluationCycle }> {
  const limit = Math.min(Math.max(1, Math.trunc(o.limit ?? DEFAULT_LIMIT)), MAX_LIMIT)
  const having = o.kind ? `HAVING ${KIND_HAVING[o.kind]}` : ''
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`
      SELECT ${COLUMNS} ${FROM}
       GROUP BY a.id, c.display_name ${having}
       ORDER BY coalesce(a.bucket_start, a.created_at) DESC, a.created_at DESC, a.id
       LIMIT $1`, [limit + 1])
    return { alerts: rows.slice(0, limit).map(item), truncated: rows.length > limit, cycle: await readEvaluationCycle(db) }
  }, source)
}

export type Intention = {
  id: string
  state: string
  suppressed_reason: string | null
  response_rule_id: string
  created_at: Date
}

export type SubjectState = {
  breached_since: Date | null
  last_fired_at: Date | null
  escalated_alert_id: string | null
  inside_since: Date | null
  last_bucket_evaluated: Date | null
}

export type AlertDetail = {
  alert: AlertItem
  // The alert this one escalates (the first of the breach), when it is an escalation.
  escalates: AlertItem | null
  // The subject's alerts, in bucket order: fired, escalated, recovered.
  timeline: AlertItem[]
  intentions: Intention[]
  // What the threshold's evaluator uses; null when the threshold is gone.
  effective: Durations | null
  // The evaluator's current state of the subject, on the bucket's clock.
  state: SubjectState | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function readAlertDetail(orgId: string, id: string, source?: Pool): Promise<AlertDetail | null> {
  if (!UUID.test(id)) return null
  return asBobApp(orgId, async (db) => {
    const one = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE a.id = $1 GROUP BY a.id, c.display_name`, [id])
    if (one.rows.length === 0) return null
    const alert = item(one.rows[0])
    let escalates: AlertItem | null = null
    if (alert.escalates_alert_id) {
      const e = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE a.id = $1 GROUP BY a.id, c.display_name`, [alert.escalates_alert_id])
      escalates = e.rows[0] ? item(e.rows[0]) : null
    }
    const timeline = alert.subject_key
      ? (await db.query(`
          SELECT ${COLUMNS} ${FROM} WHERE a.subject_key = $1 GROUP BY a.id, c.display_name
           ORDER BY coalesce(a.bucket_start, a.created_at), a.created_at, a.id LIMIT 200`, [alert.subject_key])).rows.map(item)
      : [alert]
    const intentions = (await db.query(`
      SELECT id, state, suppressed_reason, response_rule_id, created_at
        FROM bob.outbound_queue WHERE alert_log_id = $1 ORDER BY created_at, id`, [id])).rows as Intention[]
    let effective: Durations | null = null
    if (alert.threshold_id) {
      const t = await db.query(`
        SELECT e.cooldown_seconds, e.escalation_after_seconds, e.recovery_dwell_seconds
          FROM bob.threshold_configs t, LATERAL bob.bob_effective_durations(t) e WHERE t.id = $1`, [alert.threshold_id])
      effective = t.rows[0] ?? null
    }
    let state: SubjectState | null = null
    if (alert.subject_key) {
      // One row per (subject, response). The breach belongs to the subject, so
      // the clock is the same on every row; the newest evaluation is shown.
      const s = await db.query(`
        SELECT breached_since, last_fired_at, escalated_alert_id, inside_since, last_bucket_evaluated
          FROM bob.evaluation_state WHERE subject_key = $1
         ORDER BY last_bucket_evaluated DESC NULLS LAST LIMIT 1`, [alert.subject_key])
      state = s.rows[0] ?? null
    }
    return { alert, escalates, timeline, intentions, effective, state }
  }, source)
}
