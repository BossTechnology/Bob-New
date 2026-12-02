// Slice 7 as bob-web receives it (BOb-engine, docs/slice-7-drilldowns.md):
// the three levels, painted and never decided. Pure: no database, no React.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTOR_STATE_LABEL, alertComparison, markerOf, paintActorCell, paintActorTotal, rebuiltText, remainderOf,
  summarizeActors, unvouchedText, type ActorCell, type Marker, type Unattributed,
} from './drilldown.ts'
import { reasonText } from './cell-state.ts'

const CH = '11111111-1111-4111-8111-111111111111'
const A1 = 'aaaaaaaa-5555-4000-8000-000000000001'
const A2 = 'aaaaaaaa-5555-4000-8000-000000000002'
const at = (i: number) => new Date(Date.UTC(2026, 10, 18, 14, 5 * i))

const cell = (over: Partial<ActorCell> = {}): ActorCell => ({
  actor_id: A1, channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: at(0),
  state: 'observed', reasons: [], value: 1, provisional: false, liveness_source: 'traffic', ...over,
})

// ── What a cell says ─────────────────────────────────────────────────────────

test('a derived zero is a 0, and says it comes from the shift', () => {
  const p = paintActorCell(cell({ value: 0, reasons: ['none_observed'], liveness_source: 'shift' }), 'technical')
  assert.equal(p.text, '0')
  assert.equal(p.tone, 'zero')
  assert.match(p.title ?? '', /turno/)
})

test('a human off shift is not a zero: no figure at all', () => {
  for (const a of ['technical', 'viewer'] as const) {
    const p = paintActorCell(cell({ state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }), a)
    assert.equal(p.text, ACTOR_STATE_LABEL.off_shift, a)
    assert.doesNotMatch(p.text, /^0/)
  }
})

test('not observed is the em dash and never a 0, whatever the value field carries', () => {
  // Even a value of 0 on a cell the database calls not_observed must not print.
  for (const a of ['technical', 'viewer'] as const) {
    const p = paintActorCell(cell({ state: 'not_observed', reasons: ['no_actor_row'], value: 0 }), a)
    assert.equal(p.text, '—', a)
    assert.equal(p.tone, 'noRow', a)
  }
})

test('not configured and pending keep the vocabulary of the matrix cell', () => {
  const nc = paintActorCell(cell({ state: 'not_configured', reasons: ['telemetry_not_started'], value: null }), 'technical')
  assert.equal(nc.tone, 'notConfigured')
  assert.match(nc.text, /telemetría/)
  assert.deepEqual(paintActorCell(cell({ state: 'not_configured', reasons: ['telemetry_not_started'], value: null }), 'viewer'),
    { tone: 'notConfigured', text: 'No activo' })
  assert.deepEqual(paintActorCell(cell({ state: 'not_configured', reasons: ['capability_not_declared:disambiguation'], value: null }), 'viewer'),
    { tone: 'notMeasured', text: 'No se mide aquí' })
  assert.equal(paintActorCell(cell({ state: 'pending', reasons: ['not_sealed'], value: null }), 'technical').text, 'Pendiente')
})

test('a provisional figure is marked, in the words of its audience', () => {
  const tech = paintActorCell(cell({ value: 3, provisional: true }), 'technical')
  const viewer = paintActorCell(cell({ value: 3, provisional: true }), 'viewer')
  assert.equal(tech.text, '3')
  assert.ok(tech.open)
  assert.match(viewer.open ?? '', /provisional/)
})

test('the new reasons have sentences', () => {
  for (const r of ['not_on_shift', 'no_actor_row', 'unattributed', 'actor_sum_exceeds_channel']) {
    assert.notEqual(reasonText(r), r, `${r} is shown raw`)
  }
})

// ── One actor over the window ────────────────────────────────────────────────

test('an actor total sums only what was observed and tallies the rest', () => {
  const s = summarizeActors([
    cell({ bucket_start: at(0), value: 2 }),
    cell({ bucket_start: at(1), value: 0, reasons: ['none_observed'], liveness_source: 'shift' }),
    cell({ bucket_start: at(2), state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }),
    cell({ bucket_start: at(3), state: 'not_observed', reasons: ['no_actor_row'], value: null, liveness_source: null }),
  ])
  assert.equal(s.length, 1)
  assert.equal(s[0].total, 2)
  assert.deepEqual(s[0].tally, { observed: 2, off_shift: 1, not_observed: 1 })
  assert.equal(s[0].derivedZeros, 1)
  const p = paintActorTotal(s[0], 'technical')
  assert.equal(p.text, '2')
  assert.match(p.title ?? '', /1 fuera de turno/)
})

test('an actor with no observed bucket has no total: never a 0', () => {
  const s = summarizeActors([
    cell({ bucket_start: at(0), state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }),
    cell({ bucket_start: at(1), state: 'not_observed', reasons: ['no_actor_row'], value: null, liveness_source: null }),
  ])
  assert.equal(s[0].total, null)
  for (const a of ['technical', 'viewer'] as const) {
    const p = paintActorTotal(s[0], a)
    assert.equal(p.text, '—', a)
    assert.equal(p.tone, 'noRow', a)
  }
})

test('an actor whose every bucket is in one state is painted with that state', () => {
  const s = summarizeActors([
    cell({ bucket_start: at(0), state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }),
    cell({ bucket_start: at(1), state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }),
  ])
  assert.equal(paintActorTotal(s[0], 'technical').text, 'Fuera de turno')
  // The actor's total speaks like its cells: red for a real fault, gray only
  // when every bucket is kept out by an undeclared capability.
  const total = (...reasons: string[][]) => summarizeActors(reasons.map((r, i) =>
    cell({ bucket_start: at(i), state: 'not_configured', reasons: r, value: null })))[0]
  assert.deepEqual(paintActorTotal(total(['telemetry_not_started']), 'viewer'), { tone: 'notConfigured', text: 'No activo' })
  assert.deepEqual(paintActorTotal(total(['source_key_unset']), 'viewer'), { tone: 'notConfigured', text: 'No activo' })
  assert.deepEqual(paintActorTotal(total(['capability_not_declared:disambiguation']), 'viewer'),
    { tone: 'notMeasured', text: 'No se mide aquí' })
  assert.deepEqual(paintActorTotal(total(['capability_not_declared:disambiguation', 'telemetry_not_started']), 'viewer'),
    { tone: 'notConfigured', text: 'No activo' })
  // Mixed across buckets: one bucket with a real fault keeps the total red.
  assert.deepEqual(paintActorTotal(total(['capability_not_declared:disambiguation'], ['source_key_unset']), 'viewer'),
    { tone: 'notConfigured', text: 'No activo' })
  assert.equal(paintActorTotal(total(['capability_not_declared:disambiguation']), 'technical').tone, 'notConfigured')
})

test('a provisional bucket makes the total provisional', () => {
  const s = summarizeActors([cell({ value: 1 }), cell({ bucket_start: at(1), value: 1, provisional: true })])
  assert.equal(s[0].provisional, true)
  assert.ok(paintActorTotal(s[0], 'technical').open)
})

test('actors are told apart by actor and channel', () => {
  const s = summarizeActors([cell(), cell({ actor_id: A2 }), cell({ channel_id: 'other' })])
  assert.equal(s.length, 3)
})

// ── The remainder ────────────────────────────────────────────────────────────

const rem = (over: Partial<Unattributed>): Unattributed => ({
  channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: at(0),
  reasons: ['unattributed'], value: 3, provisional: false, ...over,
})

test('the unattributed remainder is a figure of its own, summed over positive rows', () => {
  const r = remainderOf([rem({ value: 3 }), rem({ bucket_start: at(1), value: 2 })], CH)
  assert.deepEqual([r.unattributed, r.exceeds], [5, null])
})

test('actors adding up to more than the channel keep their negative figure, never clamped or netted', () => {
  const r = remainderOf([
    rem({ value: 3 }),
    rem({ bucket_start: at(1), reasons: ['actor_sum_exceeds_channel'], value: -2 }),
  ], CH)
  assert.equal(r.unattributed, 3)
  assert.equal(r.exceeds, -2)
})

test('no remainder row is no remainder: null, not a 0', () => {
  const r = remainderOf([], CH)
  assert.deepEqual([r.unattributed, r.exceeds], [null, null])
  assert.deepEqual(remainderOf([rem({ channel_id: 'other' })], CH), { unattributed: null, exceeds: null, provisional: false })
})

// ── D-33 ─────────────────────────────────────────────────────────────────────

test('the rebuilt marker names the hour and says the bucket was already sealed', () => {
  const t = rebuiltText(new Date('2026-11-18T14:35:00Z'), 'technical', 'UTC')
  assert.equal(t, 'reconstruido a las 14:35 UTC, después de sellarse este bucket')
})

test('the viewer reads the same marker without the word bucket', () => {
  const t = rebuiltText(new Date('2026-11-18T14:35:00Z'), 'viewer', 'UTC')
  assert.match(t, /^reconstruido a las 14:35/)
  assert.doesNotMatch(t, /bucket|sellar/i)
})

test('unvouched is shown only to say it, and the viewer does not get the technical word', () => {
  assert.equal(unvouchedText('technical'), 'unvouched')
  assert.doesNotMatch(unvouchedText('viewer'), /unvouched|coverage/i)
})

test('markerOf finds the marker of a cell and nothing else', () => {
  const ms: Marker[] = [
    { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: at(0), rebuilt_at: at(9), unvouched: false },
    { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: at(1), rebuilt_at: null, unvouched: true },
  ]
  assert.equal(markerOf(ms, CH, at(0))?.rebuilt_at?.getTime(), at(9).getTime())
  assert.equal(markerOf(ms, CH, at(1))?.unvouched, true)
  assert.equal(markerOf(ms, CH, at(2)), undefined)
})

test('an alert shows the figure at firing next to the current one', () => {
  const c = alertComparison({ value_at_firing: 12, value_now: 9, rebuilt_after_firing: true }, 'technical')
  assert.equal(c.atFiring, '12')
  assert.equal(c.now, '9')
  assert.match(c.note ?? '', /reconstruy/)
})

test('an alert whose bucket was not rebuilt carries no note', () => {
  const c = alertComparison({ value_at_firing: 12, value_now: 12, rebuilt_after_firing: false }, 'technical')
  assert.equal(c.note, null)
})

test('the current figure of an alert is the em dash when the cell has none, never a 0', () => {
  for (const now of [null]) {
    const c = alertComparison({ value_at_firing: 12, value_now: now, rebuilt_after_firing: false }, 'viewer')
    assert.equal(c.now, '—')
  }
  // A real 0 is a 0.
  assert.equal(alertComparison({ value_at_firing: 12, value_now: 0, rebuilt_after_firing: true }, 'viewer').now, '0')
})
