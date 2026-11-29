// Reads the Slice 7 drill-downs (BOb-engine, docs/slice-7-drilldowns.md) as
// bob_app, under the claim of the box's organization: RLS applies to every row,
// no service role, no PostgREST. Every function it calls is an invoker.
//
// Two reads, one per level the screens need:
//   readDrilldown: channel -> actor, for one metric and one actor type over a
//     window (bob_actor_cell_state, bob_actor_unattributed, bob_cell_markers,
//     bob_cell_alerts);
//   readBucket: one cell (bob_cell_detail and the alerts of its bucket).
//
// F-56: bob_actor_cell_state gained liveness_source. The columns are named
// here, never `SELECT *`, so a column added later cannot change what is read.
import type { Pool, PoolClient } from 'pg'
import { BUCKET_MS } from './matrix.ts'
import type { Channel } from './matrix.ts'
import { asBobApp, BobConfigError, UnknownChannelError, readChannels, readScope, type Query, type Scope } from './projection-reader.ts'
import {
  ACTOR_TYPES, type ActorCell, type AlertRow, type CellDetail, type Marker, type Unattributed,
} from './drilldown.ts'

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const date = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string | Date))

// The three migrations of Slice 7 define these; the last one to land is the
// one that is looked for. An older database answers `false`, and the screen
// says so instead of failing.
const NEWEST = 'bob.bob_cell_alerts(uuid, uuid[], text, text, timestamptz, timestamptz)'
const DETAIL = 'bob.bob_cell_detail(uuid, uuid, text, text, timestamptz)'
const MARKERS = 'bob.bob_cell_markers(uuid, uuid[], timestamptz, timestamptz)'

export async function hasDrilldowns(db: PoolClient): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT (to_regprocedure($1) IS NOT NULL AND to_regprocedure($2) IS NOT NULL AND to_regprocedure($3) IS NOT NULL) AS present',
    [NEWEST, DETAIL, MARKERS])
  return rows[0]?.present === true
}

export type ActorInfo = { id: string; actor_type: string; display_name: string | null; display_id: string; identity_rung: string }

export type DrilldownQuery = Query & { metric?: string; actor_type?: string }

export type DrilldownRead = {
  orgId: string
  // null: this database has no Slice 7.
  present: boolean
  metric: string
  actorType: string
  selected: Channel[]
  window: Scope['window']
  actors: ActorInfo[]
  cells: ActorCell[]
  unattributed: Unattributed[]
  markers: Marker[]
  alerts: AlertRow[]
}

// The metric and actor type come from the URL: only what the matrix can send.
const METRIC = /^[a-z][a-z_]{0,63}$/

export function checkCell(q: { metric?: string; actor_type?: string }): { metric: string; actorType: string } {
  if (!q.metric || !METRIC.test(q.metric)) throw new BobConfigError('métrica inválida')
  if (!q.actor_type || !(ACTOR_TYPES as readonly string[]).includes(q.actor_type)) throw new BobConfigError('tipo de actor inválido')
  return { metric: q.metric, actorType: q.actor_type }
}

function toAlert(r: Record<string, unknown>): AlertRow {
  return {
    alert_id: r.alert_id as string, alert_type: r.alert_type as string, severity: r.severity as string,
    created_at: date(r.created_at)!, escalates_alert_id: (r.escalates_alert_id as string | null) ?? null,
    channel_id: r.channel_id as string, actor_type: (r.actor_type as string | null) ?? null,
    bucket_start: date(r.bucket_start)!, value_at_firing: num(r.value_at_firing), value_now: num(r.value_now),
    bound: num(r.bound), rebuilt_after_firing: r.rebuilt_after_firing === true,
  }
}

export async function readCellAlerts(
  db: PoolClient, orgId: string, channelIds: string[], metric: string, actorType: string | null, from: Date, to: Date,
): Promise<AlertRow[]> {
  const { rows } = await db.query(`
    SELECT alert_id, alert_type, severity, created_at, escalates_alert_id, channel_id, actor_type,
           bucket_start, value_at_firing, value_now, bound, rebuilt_after_firing
      FROM bob.bob_cell_alerts($1::uuid, $2::uuid[], $3, $4, $5, $6)
     ORDER BY bucket_start DESC, created_at DESC`,
  [orgId, channelIds, metric, actorType, from, to])
  return rows.map(toAlert)
}

export async function readDrilldown(orgId: string, q: DrilldownQuery, source?: Pool): Promise<DrilldownRead> {
  const { metric, actorType } = checkCell(q)
  return asBobApp(orgId, async (db) => {
    const scope = await readScope(db, q)
    const w = scope.window
    const base = { orgId, metric, actorType, selected: scope.selected, window: w }
    if (!(await hasDrilldowns(db))) {
      return { ...base, present: false, actors: [], cells: [], unattributed: [], markers: [], alerts: [] }
    }
    const frame = [orgId, w.channelIds, w.from, w.to, metric, actorType]
    const cells = (await db.query(`
      SELECT actor_id, channel_id, metric, actor_type, bucket_start, state, reasons, value, provisional, liveness_source
        FROM bob.bob_actor_cell_state($1::uuid, $2::uuid[], $3, $4)
       WHERE metric = $5 AND actor_type = $6
       ORDER BY bucket_start`, frame)).rows.map((r): ActorCell => ({
      actor_id: r.actor_id, channel_id: r.channel_id, metric: r.metric, actor_type: r.actor_type,
      bucket_start: date(r.bucket_start)!, state: r.state, reasons: r.reasons ?? [],
      value: num(r.value), provisional: r.provisional === true, liveness_source: r.liveness_source ?? null,
    }))
    const unattributed = (await db.query(`
      SELECT channel_id, metric, actor_type, bucket_start, reasons, value, provisional
        FROM bob.bob_actor_unattributed($1::uuid, $2::uuid[], $3, $4)
       WHERE metric = $5 AND actor_type = $6`, frame)).rows.map((r): Unattributed => ({
      channel_id: r.channel_id, metric: r.metric, actor_type: r.actor_type, bucket_start: date(r.bucket_start)!,
      reasons: r.reasons ?? [], value: Number(r.value), provisional: r.provisional === true,
    }))
    const markers = (await db.query(`
      SELECT channel_id, metric, actor_type, bucket_start, rebuilt_at, unvouched
        FROM bob.bob_cell_markers($1::uuid, $2::uuid[], $3, $4)
       WHERE metric = $5 AND actor_type = $6
       ORDER BY bucket_start DESC`, frame)).rows.map((r): Marker => ({
      channel_id: r.channel_id, metric: r.metric, actor_type: r.actor_type, bucket_start: date(r.bucket_start)!,
      rebuilt_at: date(r.rebuilt_at), unvouched: r.unvouched === true,
    }))
    const ids = [...new Set(cells.map((c) => c.actor_id))]
    const actors = ids.length === 0 ? [] : (await db.query(`
      SELECT id, actor_type, display_name, display_id, identity_rung
        FROM bob.actors WHERE id = ANY($1::uuid[])`, [ids])).rows as ActorInfo[]
    const alerts = await readCellAlerts(db, orgId, w.channelIds, metric, actorType, w.from, w.to)
    return { ...base, present: true, actors, cells, unattributed, markers, alerts }
  }, source)
}

export type BucketRead = {
  orgId: string
  present: boolean
  channel: Channel
  metric: string
  actorType: string
  bucket: Date
  // null: the database returned no cell for that bucket.
  detail: CellDetail | null
  alerts: AlertRow[]
}

export async function readBucket(
  orgId: string, q: { channel?: string; metric?: string; actor_type?: string; bucket?: string }, source?: Pool,
): Promise<BucketRead> {
  const { metric, actorType } = checkCell(q)
  const bucket = new Date(q.bucket ?? '')
  if (!q.bucket || Number.isNaN(bucket.getTime())) throw new BobConfigError('bucket inválido')
  return asBobApp(orgId, async (db) => {
    const channel = (await readChannels(db)).find((c) => c.id === q.channel)
    if (!channel) throw new UnknownChannelError(q.channel ?? '')
    const base = { orgId, channel, metric, actorType, bucket }
    if (!(await hasDrilldowns(db))) return { ...base, present: false, detail: null, alerts: [] }
    const { rows } = await db.query(`
      SELECT channel_id, metric, actor_type, bucket_start, state, reasons, value, provisional, liveness_source,
             sealed, computed_at, source_watermark, feeder_version, lag_seconds, affected_frame, rebuilt_at, unvouched
        FROM bob.bob_cell_detail($1::uuid, $2::uuid, $3, $4, $5)`,
    [orgId, channel.id, metric, actorType, bucket])
    const r = rows[0]
    const detail: CellDetail | null = r ? {
      channel_id: r.channel_id, metric: r.metric, actor_type: r.actor_type, bucket_start: date(r.bucket_start)!,
      state: r.state, reasons: r.reasons ?? [], value: num(r.value), provisional: r.provisional === true,
      liveness_source: r.liveness_source ?? null, sealed: r.sealed ?? null, computed_at: date(r.computed_at),
      source_watermark: date(r.source_watermark), feeder_version: r.feeder_version ?? null,
      lag_seconds: r.lag_seconds === null || r.lag_seconds === undefined ? null : Number(r.lag_seconds),
      affected_frame: r.affected_frame ?? null, rebuilt_at: date(r.rebuilt_at), unvouched: r.unvouched === true,
    } : null
    const alerts = await readCellAlerts(db, orgId, [channel.id], metric, actorType, bucket, new Date(bucket.getTime() + BUCKET_MS))
    return { ...base, present: true, detail, alerts }
  }, source)
}
