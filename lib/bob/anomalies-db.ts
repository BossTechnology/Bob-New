// Slice 8 on the web: the anomalies screen reads Flink's detections through
// bob.bob_detections(org, channels[], from, to) (BOb-engine #108, invoker, so
// RLS applies), as bob_app under the box's org claim (db.ts). Never the
// service role, and nothing is written: in phase 1 a detection is shown, not
// evaluated.
//
// ABSENT IS NOT NONE. With no evidence that the source was live up to the end
// of the frame, the function returns one row with the reason
// detections_source_absent instead of an empty set. That row is the state of
// the source, not a detection, and the screen says so; it is never painted as
// «no anomalies». A detection with channel_id NULL is organization-wide and
// comes back under any channel filter.
import type { Pool, PoolClient } from 'pg'
import { asBobApp } from './db.ts'
import { readScope, type Query, type Scope } from './projection-reader.ts'

const FN = 'bob.bob_detections(uuid, uuid[], timestamptz, timestamptz)'

export const SOURCE_ABSENT = 'detections_source_absent'

export const DETECTION_COLUMNS = [
  'org_id', 'source', 'detection_id', 'channel_id', 'detection', 'detected_at', 'confidence',
  'infra_evidence', 'business_evidence', 'correlation_id', 'source_watermark', 'reasons',
] as const

export type DetectionRow = {
  org_id: string
  source: string
  detection_id: string | null
  channel_id: string | null
  detection: string | null
  detected_at: Date | null
  // null is no figure, never 0.
  confidence: number | null
  infra_evidence: unknown
  business_evidence: unknown
  correlation_id: string | null
  source_watermark: Date | null
  reasons: string[]
}

// An older base answers false and the screen says the function is not there,
// instead of failing.
export async function hasDetections(db: PoolClient): Promise<boolean> {
  const { rows } = await db.query('SELECT (to_regprocedure($1) IS NOT NULL) AS present', [FN])
  return rows[0]?.present === true
}

const date = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string | number | Date))

export function toDetectionRow(r: Record<string, unknown>): DetectionRow {
  return {
    org_id: r.org_id as string,
    source: r.source as string,
    detection_id: (r.detection_id as string | null) ?? null,
    channel_id: (r.channel_id as string | null) ?? null,
    detection: (r.detection as string | null) ?? null,
    detected_at: date(r.detected_at),
    confidence: r.confidence === null || r.confidence === undefined ? null : Number(r.confidence),
    infra_evidence: r.infra_evidence ?? null,
    business_evidence: r.business_evidence ?? null,
    correlation_id: (r.correlation_id as string | null) ?? null,
    source_watermark: date(r.source_watermark),
    reasons: Array.isArray(r.reasons) ? (r.reasons as string[]) : [],
  }
}

export type Detections = {
  // true: the source is not confirmed up to the end of the frame.
  sourceAbsent: boolean
  // The last watermark the source reported, when the absent row carries one.
  watermark: Date | null
  // Newest first; the absent row is not one of them.
  detections: DetectionRow[]
}

export function splitDetections(rows: DetectionRow[]): Detections {
  const absent = rows.find((r) => r.reasons.includes(SOURCE_ABSENT))
  const detections = rows
    .filter((r) => !r.reasons.includes(SOURCE_ABSENT))
    .sort((x, y) => (y.detected_at?.getTime() ?? 0) - (x.detected_at?.getTime() ?? 0))
  return { sourceAbsent: absent !== undefined, watermark: absent?.source_watermark ?? null, detections }
}

export type AnomaliesScreen = Scope & {
  orgId: string
  // false: this database has no bob_detections.
  present: boolean
  sourceAbsent: boolean
  sourceWatermark: Date | null
  detections: DetectionRow[]
}

export async function readAnomaliesScreen(orgId: string, q: Query, source?: Pool): Promise<AnomaliesScreen> {
  return asBobApp(orgId, async (db) => {
    const scope = await readScope(db, q)
    const base = { ...scope, orgId }
    if (!(await hasDetections(db))) {
      return { ...base, present: false, sourceAbsent: false, sourceWatermark: null, detections: [] }
    }
    const w = scope.window
    const { rows } = await db.query(`
      SELECT ${DETECTION_COLUMNS.join(', ')}
        FROM bob.bob_detections($1::uuid, $2::uuid[], $3, $4)`, [orgId, w.channelIds, w.from, w.to])
    const s = splitDetections(rows.map(toDetectionRow))
    return { ...base, present: true, sourceAbsent: s.sourceAbsent, sourceWatermark: s.watermark, detections: s.detections }
  }, source)
}
