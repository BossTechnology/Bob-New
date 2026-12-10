// Slice 3 states as bob-web receives them: attached, never decided here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reasonSummary, reasonText, rowTotalOf, stateForChannel, stateOf, type CellState, type RowTotal } from './cell-state.ts'
import { buildMatrix, type Channel } from './matrix.ts'
import { paintCell } from './screen-copy.ts'
import { buildInteractions, buildQuality } from './screens.ts'

const CH: Channel[] = [
  { id: 'c1', name: 'WhatsApp', type: 'whatsapp', lag_seconds: 0, idle_bound_seconds: null, capabilities: ['resolution'] },
  { id: 'c2', name: 'Voice', type: 'voice', lag_seconds: 900, idle_bound_seconds: null, capabilities: [] },
]
const cov = (n: number, m: number, excluded: CellState['coverage']['excluded'] = []) => ({ n, m, excluded })
const cell = (metric: string, actor: string | null, state: CellState['state'], reasons: string[] = [],
  value: number | null = null, coverage = cov(0, 2)): CellState =>
  ({ metric, actor_type: actor, state, reasons, value, provisional: false, coverage })

test('without the rollup, cells carry no state and paint as before', () => {
  const m = buildMatrix([], [], CH, null)
  const abandoned = m.rows.find((r) => r.spec.id === 'abandoned')!
  assert.equal(abandoned.cells.user.kind, 'no_row')
  assert.equal(abandoned.cells.user.state, undefined)
})

const total = (metric: string, state: CellState['state'], reasons: string[] = [], value: number | null = null,
  coverage = cov(0, 2)): RowTotal => ({ metric, state, reasons, value, provisional: false, coverage })

test('a no-row cell takes the state the database resolved, not a 0', () => {
  const cells = [
    cell('abandoned', 'user', 'not_configured', ['idle_bound_not_declared']),
    cell('abandoned', 'asa', 'not_configured', ['idle_bound_not_declared']),
    cell('abandoned', 'human', 'not_configured', ['idle_bound_not_declared']),
  ]
  const totals = [total('abandoned', 'not_configured', ['idle_bound_not_declared'])]
  const m = buildMatrix([], [], CH, cells, totals)
  const row = m.rows.find((r) => r.spec.id === 'abandoned')!
  assert.equal(row.cells.user.kind, 'no_row')
  assert.equal(row.cells.user.state?.state, 'not_configured')
  assert.deepEqual(row.cells.asa.state?.reasons, ['idle_bound_not_declared'])
  assert.equal(row.total.state?.state, 'not_configured')
})

// The row total is bob.bob_cell_row_total's (BOb-engine #103): no rule of the
// web decides it. The actor states below would have made the old TypeScript
// rule say observed; the database says pending, and pending is what is painted.
test('the row total is the one bob_cell_row_total gave, not one made from the actors', () => {
  const cells = [
    cell('resolved', 'user', 'not_applicable'),
    cell('resolved', 'asa', 'observed', ['actor_not_present'], 0, cov(1, 1)),
    cell('resolved', 'human', 'pending', ['not_sealed']),
  ]
  const totals = [total('resolved', 'pending', ['not_sealed'], null, cov(0, 1))]
  const row = buildMatrix([], [], CH, cells, totals).rows.find((r) => r.spec.id === 'resolved')!
  assert.equal(row.cells.asa.state?.state, 'observed')
  assert.deepEqual(row.total.state, { state: 'pending', reasons: ['not_sealed'], provisional: false, coverage: cov(0, 1), value: null })
})

test('without bob_cell_row_total the total carries no state and paints what the projections hold', () => {
  const cells = [cell('resolved', 'asa', 'observed', [], 3, cov(1, 1))]
  const counts = [{ key: 'resolved', actor_type: 'asa' as const, rows: 2, value: 3, open: 0 }]
  const row = buildMatrix(counts, [], CH, cells, null).rows.find((r) => r.spec.id === 'resolved')!
  assert.equal(row.cells.asa.state?.state, 'observed')
  assert.equal(row.total.state, undefined)
  assert.equal(row.total.kind, 'value')
})

// Contract amendment of #103: zero rows from the function (no selected channel
// the caller can see, or an empty frame) is not a 0. The total is painted as
// no data, even where the projections summed something.
test('a metric bob_cell_row_total did not answer for is no data, never a 0', () => {
  const counts = [{ key: 'escalations', actor_type: 'asa' as const, rows: 1, value: 0, open: 0 }]
  const m = buildMatrix(counts, [], CH, [], [total('resolved', 'observed', [], 2, cov(1, 1))])
  const row = m.rows.find((r) => r.spec.id === 'escalations')!
  assert.equal(row.total.kind, 'no_row')
  assert.equal(row.total.state, undefined)
  for (const a of ['viewer', 'technical'] as const) assert.notEqual(paintCell(row.total, a).text, '0')
})

test('when bob_cell_row_total failed, every total is no data, never a 0', () => {
  const counts = [{ key: 'resolved', actor_type: 'asa' as const, rows: 1, value: 0, open: 0 }]
  const m = buildMatrix(counts, [], CH, [], 'unreadable')
  for (const row of m.rows.filter((r) => r.spec.metric)) {
    assert.equal(row.total.kind, 'no_row', row.spec.id)
    assert.equal(row.total.state, undefined, row.spec.id)
  }
})

// Same amendment: an observed total that is not zero can carry none_observed,
// because it gathers the reasons of all its observed cells and some are zeros.
// It is not «the figure is zero», so the total does not say so.
test('a non-zero observed total drops none_observed; a zero one keeps it', () => {
  const read = (value: number | null) => rowTotalOf({ metric: 'resolved', state: 'observed', reasons: ['none_observed', 'actor_not_present'],
    value, provisional: true, coverage: { n: 1, m: 2, excluded: [] } })
  assert.deepEqual(read(4).reasons, ['actor_not_present'])
  assert.equal(read(4).value, 4)
  assert.equal(read(4).provisional, true)
  assert.deepEqual(read(0).reasons, ['none_observed', 'actor_not_present'])
  const pending = rowTotalOf({ metric: 'resolved', state: 'pending', reasons: ['not_sealed'], value: null, provisional: false,
    coverage: { n: 0, m: 1, excluded: [] } })
  assert.deepEqual(pending.reasons, ['not_sealed'])
  assert.equal(pending.value, null)
})

test('rowTotalOf reads the database row as it comes: numeric as a number, no reasons as none', () => {
  const t = rowTotalOf({ metric: 'abandoned', state: 'observed', reasons: null, value: '7', provisional: null,
    coverage: { n: 2, m: 2, excluded: [] } })
  assert.deepEqual(t, { metric: 'abandoned', state: 'observed', reasons: [], value: 7, provisional: false, coverage: { n: 2, m: 2, excluded: [] } })
})

test('Response quality gets its state even though no projection carries it', () => {
  const m = buildMatrix([], [], CH, [cell('response_quality', 'user', 'not_configured', ['no_definition:D-15'])])
  const q = m.rows.find((r) => r.spec.id === 'quality')!
  assert.equal(q.cells.user.state?.state, 'not_configured')
})

test('interaction duration per channel: excluded channels carry their own state', () => {
  const st = cell('interaction_duration', 'user', 'observed', [], 4, cov(1, 2, [
    { channel_id: 'c2', state: 'not_configured', reasons: ['capability_not_declared:resolution'] },
  ]))
  const s = buildInteractions([{ channel_id: 'c1', rows: 2, n: 4, sum_ms: 8000, open: 0 }], CH, [st])
  assert.equal(s.avgDuration.state?.state, 'observed')
  const voice = s.byChannel.find((b) => b.channel.id === 'c2')!
  assert.equal(voice.avgDuration.state?.state, 'not_configured')
  assert.equal(s.byChannel.find((b) => b.channel.id === 'c1')!.avgDuration.state?.state, 'observed')
  assert.equal(stateForChannel(stateOf([st], 'interaction_duration', 'user'), 'c2')?.reasons[0],
    'capability_not_declared:resolution')
})

test('sentiment panels take the channel-level state (actor_type null)', () => {
  const q = buildQuality([], [], CH, [
    cell('orga', null, 'not_observed', ['no_liveness']),
    cell('meca', null, 'not_configured', ['capability_not_declared:meca_rum']),
  ])
  assert.equal(q.orga.total.state?.state, 'not_observed')
  assert.equal(q.meca.states.s2.state?.state, 'not_configured')
})

test('reasons become sentences, the first one plus how many more', () => {
  assert.match(reasonText('capability_not_declared:resolution'), /resolución/)
  assert.match(reasonText('no_definition:D-15'), /D-15/)
  assert.equal(reasonText('something_new'), 'something_new')
  // D55: with the switch off (the default on a box), ORGA cells carry this reason; never the bare code.
  assert.match(reasonText('sentiment_switch_off'), /apagado/)
  assert.notEqual(reasonText('sentiment_switch_off'), 'sentiment_switch_off')
  assert.match(reasonSummary(['telemetry_not_started', 'source_key_unset']), /\(y 1 más\)$/)
})
