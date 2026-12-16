// Slice 5 on the web: the reads and writes of the threshold screens, all as
// bob_app under the box's org claim (db.ts). Never the service role.
//
// Reads: the thresholds with their effective durations (bob_effective_durations),
// and the status of every subject and bucket (bob_threshold_status, invoker, so
// RLS applies). Writes: only what an admin or analyst configures, a
// threshold_configs row and the level of a response_rules row. The evaluator's
// tables (alert_log, evaluation_state) and the outbox are not written from
// here, and the base would refuse bob_app for alert_log in any case (F-53).
//
// The base's limits are not repeated: a refusal throws the pg error as it came
// (dbRefusal shows it).
import type { Pool, PoolClient } from 'pg'
import { asBobApp } from './db.ts'
import { BUCKET_MS, ceilToBucket, type Channel } from './matrix.ts'
import { UnknownChannelError, readChannels, readWatermark, resolveWindow } from './projection-reader.ts'
import { readEvaluationCycle, type EvaluationCycle } from './evaluation-cycle.ts'
import type { PeakWindow, StatusRow, ThresholdPatch } from './thresholds.ts'

export type Durations = {
  cooldown_seconds: number
  escalation_after_seconds: number
  recovery_dwell_seconds: number
}

export type ThresholdRow = {
  id: string
  metric_id: string
  scope_kind: string
  scope_ref: string | null
  upper_bound: number | null
  lower_bound: number | null
  peak_mode: string
  peak_windows: PeakWindow[]
  // The zone the windows are read in. null before BOb-engine 3.5.
  peak_timezone?: string | null
  // What the row says: NULL inherits.
  cooldown_seconds: number | null
  escalation_after_seconds: number | null
  recovery_dwell_seconds: number | null
  // What the evaluator reads: COALESCE(column, default function).
  effective: Durations
  // False when the catalog has no such metric: the evaluator joins on the
  // catalog's names, so nothing evaluates it (the simulator saves under its own keys).
  in_catalog: boolean
}

export type ResponseLevelRow = {
  id: string
  threshold_id: string
  type: string
  name: string
  trigger_level: number | null
  sustained_for_seconds: number | null
}

export type ThresholdsRead = {
  thresholds: ThresholdRow[]
  responses: ResponseLevelRow[]
  defaults: Durations
  // The catalog's metrics a threshold can hang from.
  metrics: string[]
  // Those of them limited in seconds (BOb-engine 0.2). Empty on a base without it.
  durations?: string[]
  // Whether windows can carry days and a time zone (BOb-engine 3.5).
  zonas?: boolean
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export async function readThresholds(orgId: string, source?: Pool): Promise<ThresholdsRead> {
  return asBobApp(orgId, (db) => thresholdsIn(db), source)
}

// Days inside a window have no column of their own, and the engine before 3.5
// accepts and ignores them: the zone's column is what says both are read.
async function conZonas(db: PoolClient): Promise<boolean> {
  return (await db.query(`
    SELECT 1 FROM pg_attribute
     WHERE attrelid = 'bob.threshold_configs'::regclass AND attname = 'peak_timezone' AND NOT attisdropped`)).rows.length > 0
}

async function thresholdsIn(db: PoolClient): Promise<ThresholdsRead> {
  // to_jsonb: threshold_unit does not exist before BOb-engine 0.2, and there a
  // duration limit would compare how many samples there were.
  const catalog = (await db.query(`
    SELECT k.metric, coalesce(bool_or(to_jsonb(k)->>'threshold_unit' = 'seconds'), false) AS seconds
      FROM bob.cell_catalog k
     GROUP BY k.metric
    HAVING bool_or(NOT k.degenerate) OR bool_or(to_jsonb(k)->>'threshold_unit' = 'seconds')
     ORDER BY k.metric`)).rows
  const metrics = catalog.map((r) => r.metric as string)
  const durations = catalog.filter((r) => r.seconds).map((r) => r.metric as string)
  const { rows } = await db.query(`
    SELECT t.id, t.metric_id, t.scope_kind, t.scope_ref, t.upper_bound, t.lower_bound, t.peak_mode, t.peak_windows,
           to_jsonb(t)->>'peak_timezone' AS peak_timezone,
           t.cooldown_seconds, t.escalation_after_seconds, t.recovery_dwell_seconds,
           e.cooldown_seconds AS eff_cooldown, e.escalation_after_seconds AS eff_escalation,
           e.recovery_dwell_seconds AS eff_dwell
      FROM bob.threshold_configs t, LATERAL bob.bob_effective_durations(t) e
     ORDER BY t.metric_id, t.scope_kind, coalesce(t.scope_ref, '')`)
  const responses = (await db.query(`
    SELECT id, threshold_id, type, name, trigger_level, sustained_for_seconds
      FROM bob.response_rules WHERE threshold_id IS NOT NULL ORDER BY created_at, id`)).rows
  const d = (await db.query(`
    SELECT bob.bob_default_cooldown_seconds() AS c, bob.bob_default_escalation_after_seconds() AS e,
           bob.bob_default_recovery_dwell_seconds() AS r`)).rows[0]
  return {
    metrics, durations, zonas: await conZonas(db),
    thresholds: rows.map((r): ThresholdRow => ({
      id: r.id, metric_id: r.metric_id, scope_kind: r.scope_kind, scope_ref: r.scope_ref,
      upper_bound: num(r.upper_bound), lower_bound: num(r.lower_bound),
      peak_mode: r.peak_mode, peak_windows: r.peak_windows, peak_timezone: r.peak_timezone,
      cooldown_seconds: r.cooldown_seconds, escalation_after_seconds: r.escalation_after_seconds,
      recovery_dwell_seconds: r.recovery_dwell_seconds,
      effective: {
        cooldown_seconds: r.eff_cooldown, escalation_after_seconds: r.eff_escalation,
        recovery_dwell_seconds: r.eff_dwell,
      },
      in_catalog: metrics.includes(r.metric_id),
    })),
    responses: responses.map((r): ResponseLevelRow => ({
      id: r.id, threshold_id: r.threshold_id, type: r.type, name: r.name,
      trigger_level: num(r.trigger_level), sustained_for_seconds: r.sustained_for_seconds,
    })),
    defaults: { cooldown_seconds: d.c, escalation_after_seconds: d.e, recovery_dwell_seconds: d.r },
  }
}

// bob.bob_threshold_status over [from, to) for the channels: one row per
// subject and bucket. The one implementation of "is it breaching" (§5): this
// never reads evaluation_state or response_rules.
export async function readStatusRows(
  db: PoolClient, orgId: string, w: { from: Date; to: Date; channelIds: string[] },
): Promise<StatusRow[]> {
  const { rows } = await db.query(`
    SELECT threshold_id, subject_key, channel_id, metric, actor_type, bucket_start, status, side,
           bound, value, severity, proximity_pct, sealed, in_peak_window, reasons
      FROM bob.bob_threshold_status($1::uuid, $2::uuid[], $3, $4)
     ORDER BY subject_key, bucket_start`, [orgId, w.channelIds, w.from, w.to])
  return rows.map((r): StatusRow => ({
    threshold_id: r.threshold_id, subject_key: r.subject_key, channel_id: r.channel_id, metric: r.metric,
    actor_type: r.actor_type, bucket_start: r.bucket_start, status: r.status, side: r.side,
    bound: num(r.bound), value: num(r.value), severity: r.severity, proximity_pct: r.proximity_pct,
    sealed: r.sealed === true, in_peak_window: r.in_peak_window === true, reasons: r.reasons ?? [],
  }))
}

export type ThresholdsScreen = ThresholdsRead & {
  channels: Channel[]
  selected: Channel[]
  window: { from: Date; to: Date; channelIds: string[] }
  watermark: Date | null
  status: StatusRow[]
  // When the evaluator last ran; an empty screen is not «all in order».
  cycle: EvaluationCycle
}

// The default window of the screen: the last hour of sealed buckets. The status
// is computed by the base for every subject and bucket, so the window stays small.
export const STATUS_BUCKETS = 12

export async function readThresholdsScreen(
  orgId: string, q: { from?: string; to?: string; channel?: string; range?: string; tz?: string }, source?: Pool,
): Promise<ThresholdsScreen> {
  return asBobApp(orgId, async (db) => {
    const channels = await readChannels(db)
    const selected = q.channel ? channels.filter((c) => c.id === q.channel) : channels
    if (q.channel && selected.length === 0) throw new UnknownChannelError(q.channel)
    const watermark = await readWatermark(db)
    const to = q.to ? new Date(q.to) : ceilToBucket(watermark ?? new Date())
    const dflt = !q.from && !q.range && !Number.isNaN(to.getTime())
      ? new Date(to.getTime() - STATUS_BUCKETS * BUCKET_MS).toISOString() : q.from
    const { from, to: end } = resolveWindow({ ...q, from: dflt, to: q.to }, watermark)
    const window = { from, to: end, channelIds: selected.map((c) => c.id) }
    return {
      ...(await thresholdsIn(db)), channels, selected, window, watermark,
      status: await readStatusRows(db, orgId, window),
      cycle: await readEvaluationCycle(db),
    }
  }, source)
}

export async function readThresholdStatus(
  orgId: string, w: { from: Date; to: Date; channelIds: string[] }, source?: Pool,
): Promise<StatusRow[]> {
  return asBobApp(orgId, (db) => readStatusRows(db, orgId, w), source)
}

// ── Writing ──────────────────────────────────────────────────────────────────

export type SavedThreshold = Pick<ThresholdRow,
  'id' | 'metric_id' | 'upper_bound' | 'lower_bound' | 'peak_mode' | 'peak_windows'
  | 'cooldown_seconds' | 'escalation_after_seconds' | 'recovery_dwell_seconds'>

// The company-wide threshold of one metric: one statement, so two saves cannot
// make two rows (the unique index of F-48 decides which row is "the same").
// Every limit is the base's: a CHECK or a trigger that refuses throws, the
// transaction rolls back and the error reaches dbRefusal untouched.
export async function saveThreshold(
  orgId: string, metricId: string, p: ThresholdPatch, source?: Pool,
): Promise<SavedThreshold> {
  return asBobApp(orgId, async (db) => {
    const zonas = await conZonas(db)
    // Before 3.5 there is no column: UTC is what that engine reads anyway.
    const zona = !zonas && p.peak_timezone === 'UTC' ? undefined : p.peak_timezone
    // Saved where nothing reads them, days and zones would only look applied.
    if ((zona !== undefined || p.peak_windows.some((w) => w.days)) && !zonas) throw new PeakUnsupportedError()
    const { rows } = await db.query(`
      INSERT INTO bob.threshold_configs
        (org_id, metric_id, upper_bound, lower_bound, peak_mode, peak_windows,
         cooldown_seconds, escalation_after_seconds, recovery_dwell_seconds${zona === undefined ? '' : ', peak_timezone'})
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9${zona === undefined ? '' : ', $10'})
      ON CONFLICT (org_id, metric_id, scope_kind, (coalesce(scope_ref, '')))
      DO UPDATE SET upper_bound = EXCLUDED.upper_bound, lower_bound = EXCLUDED.lower_bound,
                    peak_mode = EXCLUDED.peak_mode, peak_windows = EXCLUDED.peak_windows,
                    cooldown_seconds = EXCLUDED.cooldown_seconds,
                    escalation_after_seconds = EXCLUDED.escalation_after_seconds,
                    recovery_dwell_seconds = EXCLUDED.recovery_dwell_seconds,${zona === undefined ? '' : `
                    peak_timezone = EXCLUDED.peak_timezone,`}
                    updated_at = now()
      RETURNING id, metric_id, upper_bound, lower_bound, peak_mode, peak_windows,
                cooldown_seconds, escalation_after_seconds, recovery_dwell_seconds`,
    [orgId, metricId, p.upper_bound, p.lower_bound, p.peak_mode, JSON.stringify(p.peak_windows),
      p.cooldown_seconds, p.escalation_after_seconds, p.recovery_dwell_seconds, ...(zona === undefined ? [] : [zona])])
    const r = rows[0]
    return { ...r, upper_bound: num(r.upper_bound), lower_bound: num(r.lower_bound) }
  }, source, { write: true })
}

export class ResponseNotFoundError extends Error {}
export class PeakUnsupportedError extends Error {
  constructor() { super('Esta base todavía no admite días ni zona horaria en la hora pico.') }
}

// Only the two columns Slice 5 added to a response. Which side of the bound the
// level may sit on (F-59) is the trigger's to say.
export async function saveResponseLevel(
  orgId: string, responseId: string, p: { trigger_level: number | null; sustained_for_seconds: number | null },
  source?: Pool,
): Promise<ResponseLevelRow> {
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`
      UPDATE bob.response_rules SET trigger_level = $3, sustained_for_seconds = $4
       WHERE id = $2 AND org_id = $1
   RETURNING id, threshold_id, type, name, trigger_level, sustained_for_seconds`,
    [orgId, responseId, p.trigger_level, p.sustained_for_seconds])
    if (rows.length === 0) throw new ResponseNotFoundError('response not found')
    const r = rows[0]
    return { ...r, trigger_level: num(r.trigger_level) }
  }, source, { write: true })
}
