// The anomalies read, without a database: how the rows of bob.bob_detections
// become a screen. Absent is not none: the one row with
// detections_source_absent is the source's state, never a detection, and a
// frame with no row at all is a source that reported nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DETECTION_COLUMNS, SOURCE_ABSENT, splitDetections, toDetectionRow } from './anomalies-db.ts'

const ORG = '00000000-0000-4000-8000-000000000000'
const CH = '11111111-1111-4111-8111-111111111111'
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min))

const raw = (over: Record<string, unknown> = {}) => ({
  org_id: ORG, source: 'flink', detection_id: 'det-demo-1', channel_id: CH, detection: 'Patrón demo',
  detected_at: at(5), confidence: '0.8750', infra_evidence: { nota: 'demo' }, business_evidence: null,
  correlation_id: 'corr-demo-1', source_watermark: at(60), reasons: [], ...over,
})
const absentRaw = (over: Record<string, unknown> = {}) => raw({
  detection_id: null, channel_id: null, detection: null, detected_at: null, confidence: null,
  infra_evidence: null, business_evidence: null, correlation_id: null, source_watermark: null,
  reasons: [SOURCE_ABSENT], ...over,
})

test('the columns are named, never a star', () => {
  assert.ok(DETECTION_COLUMNS.includes('detection_id'))
  assert.ok(DETECTION_COLUMNS.includes('reasons'))
  assert.equal(DETECTION_COLUMNS.includes('*' as never), false)
})

test('a detection: numeric confidence becomes a number, the instant a Date', () => {
  const r = toDetectionRow(raw())
  assert.equal(r.confidence, 0.875)
  assert.equal(r.detected_at?.getTime(), at(5).getTime())
  assert.equal(r.channel_id, CH)
})

test('a confidence of 0 is a number; a missing one stays null, never 0', () => {
  assert.equal(toDetectionRow(raw({ confidence: '0' })).confidence, 0)
  assert.equal(toDetectionRow(raw({ confidence: null })).confidence, null)
})

test('the absent row is the source state, not a detection', () => {
  const s = splitDetections([absentRaw()].map(toDetectionRow))
  assert.equal(s.sourceAbsent, true)
  assert.deepEqual(s.detections, [])
  assert.equal(s.watermark, null)
})

test('the absent row carries the last watermark the source reported', () => {
  const s = splitDetections([absentRaw({ source_watermark: at(30) })].map(toDetectionRow))
  assert.equal(s.sourceAbsent, true)
  assert.equal(s.watermark?.getTime(), at(30).getTime())
})

test('detections with a live source: present, none absent', () => {
  const s = splitDetections([raw(), raw({ detection_id: 'det-demo-2', detected_at: at(10) })].map(toDetectionRow))
  assert.equal(s.sourceAbsent, false)
  assert.equal(s.detections.length, 2)
})

test('detections beside an absent row: both are kept, the source is still not confirmed', () => {
  const s = splitDetections([raw(), absentRaw({ source_watermark: at(6) })].map(toDetectionRow))
  assert.equal(s.sourceAbsent, true)
  assert.equal(s.detections.length, 1)
})

test('no row at all is not «absent» and not a detection: the function always says one or the other', () => {
  const s = splitDetections([])
  assert.equal(s.sourceAbsent, false)
  assert.deepEqual(s.detections, [])
})

test('newest detection first; an organization-wide one (channel null) is kept', () => {
  const s = splitDetections([
    raw({ detection_id: 'a', detected_at: at(5) }),
    raw({ detection_id: 'b', detected_at: at(20), channel_id: null }),
    raw({ detection_id: 'c', detected_at: at(10) }),
  ].map(toDetectionRow))
  assert.deepEqual(s.detections.map((d) => d.detection_id), ['b', 'c', 'a'])
  assert.equal(s.detections[0].channel_id, null)
})
