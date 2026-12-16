// The matrix builder keeps contract §5: no row is not a zero.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildMatrix, cellOf, countRow, declaredBy, durationRow, MATRIX_ROWS,
  type Channel, type CountAggregate,
} from './matrix.ts'
import type { AvailableRead } from './available-db.ts'
import type { StateInfo } from './cell-state.ts'
import { paintCell } from './screen-copy.ts'

const ch = (name: string, capabilities: string[], idle: number | null = null): Channel =>
  ({ id: name, name, type: 'chat', lag_seconds: 60, idle_bound_seconds: idle, capabilities })
const spec = (id: string) => MATRIX_ROWS.find((r) => r.id === id)!

test('a cell with no projection row is no_row, never zero', () => {
  assert.deepEqual(cellOf(0, 0, 0, null), { kind: 'no_row' })
  const m = buildMatrix([], [], [ch('A', ['resolution'])])
  for (const row of m.rows) {
    assert.equal(row.total.kind, 'no_row', `${row.spec.id} total`)
    for (const a of m.actors) assert.equal(row.cells[a].kind, 'no_row', `${row.spec.id} ${a}`)
  }
})

test('rows that sum to zero are zero, and keep how many rows there were', () => {
  const agg: CountAggregate[] = [{ key: 'abstained', actor_type: 'user', rows: 2, value: 0, open: 1 }]
  const m = buildMatrix(agg, [], [ch('A', ['orga_conversation'])])
  const abstained = m.labelFailures.find((r) => r.spec.id === 'abstained')!
  assert.deepEqual(abstained.cells.user, { kind: 'zero', rows: 2, open: 1 })
  assert.equal(abstained.cells.asa.kind, 'no_row')
})

test('one actor with rows does not turn the other actors into zeros', () => {
  const agg: CountAggregate[] = [{ key: 'resolved', actor_type: 'human', rows: 1, value: 3, open: 0 }]
  const r = countRow(spec('resolved'), agg, [ch('A', ['resolution'])], ['user', 'asa', 'human'])
  assert.equal(r.cells.user.kind, 'no_row')
  assert.equal(r.cells.asa.kind, 'no_row')
  assert.deepEqual(r.cells.human, { kind: 'value', value: 3, rows: 1, open: 0, pct: 1 })
  assert.deepEqual(r.total, { kind: 'value', value: 3, rows: 1, open: 0, pct: null })
})

test('shares are over the actors that have rows', () => {
  const agg: CountAggregate[] = [
    { key: 'resolved', actor_type: 'asa', rows: 1, value: 1, open: 0 },
    { key: 'resolved', actor_type: 'human', rows: 2, value: 3, open: 0 },
  ]
  const r = countRow(spec('resolved'), agg, [], ['user', 'asa', 'human'])
  assert.equal(r.cells.asa.kind === 'value' && r.cells.asa.pct, 0.25)
  assert.equal(r.cells.human.kind === 'value' && r.cells.human.pct, 0.75)
})

test('not configured is about declarations, and is reported apart from the cells', () => {
  const channels = [ch('A', ['orga_conversation']), ch('B', [], 1800)]
  const m = buildMatrix([], [], channels)
  const row = (id: string) => m.rows.find((r) => r.spec.id === id)!
  assert.deepEqual(row('resolved').declaredBy, [])
  assert.deepEqual(row('abandoned').declaredBy, ['B'])
  assert.equal(row('escalations').declaredBy, null)
  assert.equal(row('disambiguation').declaredBy, null)
  assert.equal(row('resolved').cells.user.kind, 'no_row')
})

test('a response time with rows but n = 0 keeps its rows; no rows is no_row', () => {
  const r = durationRow(spec('response_time'),
    [{ actor_type: 'asa', rows: 1, n: 0, sum_ms: 0, open: 0 }],
    [ch('A', ['response_time'])], ['user', 'asa', 'human'])
  assert.equal(r.cells.user.kind, 'no_row')
  assert.equal(r.cells.asa.kind, 'zero')
})

test('an arep column appears only when a row carries arep', () => {
  assert.deepEqual(buildMatrix([], [], []).actors, ['user', 'asa', 'human'])
  const m = buildMatrix([{ key: 'resolved', actor_type: 'arep', rows: 1, value: 1, open: 0 }], [], [])
  assert.deepEqual(m.actors, ['user', 'asa', 'human', 'arep'])
})

test('Derivaciones and Desambiguación carry the capability the engine names, with no figure computed from it', () => {
  const row = (id: string) => MATRIX_ROWS.find((r) => r.id === id)!
  assert.deepEqual(row('escalations').source, { kind: 'engine_capability', capability: 'escalation' })
  assert.deepEqual(row('disambiguation').source, { kind: 'engine_capability', capability: 'disambiguation' })
  // Declared or not on a channel, the declaration does not move the row.
  assert.equal(declaredBy(row('escalations').source, [ch('A', ['escalation'])]), null)
})

// ── Disponibles (Slice 3 §4): bob.bob_available_state ───────────────────────

const avail = (id = 'available') => (read: AvailableRead) => buildMatrix([], [], [ch('A', [])], null, null, read).rows.find((r) => r.spec.id === id)!

test('Disponibles paints what the database resolved, per actor, with no total', () => {
  const row = avail()([
    { actor_type: 'asa', state: 'observed', reasons: [], value: 3 },
    { actor_type: 'human', state: 'observed', reasons: [], value: 12 },
  ])
  assert.equal(row.cells.human.kind, 'value')
  assert.equal(row.cells.human.kind === 'value' && row.cells.human.value, 12)
  assert.equal(row.cells.asa.state?.state, 'observed')
  // FR-20: availability is never summed across actors.
  assert.equal(row.total.kind, 'no_row')
  assert.equal(row.total.state?.state, 'not_applicable')
})

test('Disponibles with no actors seeded is absent, never 0', () => {
  const row = avail()([
    { actor_type: 'asa', state: 'observed', reasons: ['no_live_instances'], value: 0 },
    { actor_type: 'human', state: 'observed', reasons: ['no_skilled_actors'], value: 0 },
  ])
  for (const a of ['asa', 'human'] as const) {
    assert.equal(row.cells[a].kind, 'no_row', a)
    assert.equal(row.cells[a].state?.state, 'not_observed', a)
  }
})

test('a zero the database declared stays a zero', () => {
  const row = avail()([
    { actor_type: 'human', state: 'observed', reasons: ['none_on_shift'], value: 0 },
  ])
  assert.equal(row.cells.human.kind, 'zero')
})

test('Disponibles for users is absent: the function is called without volume', () => {
  const row = avail()([{ actor_type: 'user', state: 'observed', reasons: ['no_actors_available'], value: 0 }])
  assert.equal(row.cells.user.kind, 'no_row')
  assert.equal(row.cells.user.state?.state, 'not_observed')
})

test('without the function, or when it failed, every Disponibles cell is absent and the rest still builds', () => {
  for (const read of [null, 'unreadable'] as const) {
    const m = buildMatrix([], [], [ch('A', [])], null, null, read)
    const row = m.rows.find((r) => r.spec.id === 'available')!
    for (const a of m.actors) {
      assert.equal(row.cells[a].kind, 'no_row', `${read} ${a}`)
      assert.equal(row.cells[a].state?.state, 'not_observed', `${read} ${a}`)
    }
    assert.equal(m.rows.length, MATRIX_ROWS.length)
  }
})

test('a mean over no samples has no figure: never a 0, with or without a state (BOB-50)', () => {
  const r = durationRow(spec('response_time'),
    [{ actor_type: 'asa', rows: 1, n: 0, sum_ms: 0, open: 0 }],
    [ch('A', ['response_time'])], ['user', 'asa', 'human'])
  const observed: StateInfo = { state: 'observed', reasons: [], provisional: false, coverage: { n: 1, m: 1, excluded: [] }, value: 0 }
  for (const cell of [r.cells.asa, { ...r.cells.asa, state: observed }, { ...r.cells.user, state: observed }]) {
    for (const a of ['viewer', 'technical'] as const) {
      const p = paintCell(cell, a)
      assert.equal(p.tone, 'noRow', `${a} ${cell.kind}`)
      assert.doesNotMatch(p.text, /0/)
    }
  }
  // How many responses there were is a count, and zero of them is a figure.
  assert.equal(paintCell(r.total, 'viewer').text, '0')
})
