// The queue block (contract §6.9): one row per queue, never a total.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  QUEUE_FIGURES, buildQueues, paintQueueFigure, queueAt, queueEmpty, queueSeen,
  type QueueStateRow,
} from './queue.ts'
import type { Channel } from './matrix.ts'

const ch = (id: string, name: string, capabilities: string[] = ['queue']): Channel =>
  ({ id, name, type: 'voice', lag_seconds: 0, idle_bound_seconds: null, capabilities })
const PBX = ch('11111111-1111-4111-8111-111111111111', 'PBX')
const WA = ch('22222222-2222-4222-8222-222222222222', 'WhatsApp', [])
const AT = new Date('2026-12-01T15:00:00Z')

const row = (o: Partial<QueueStateRow>): QueueStateRow => ({
  channel_id: PBX.id, queue_ref: 'ventas', state: 'observed', reasons: [],
  observed_at: new Date('2026-12-01T14:57:00Z'),
  waiting: 2, agents_logged_in: 5, agents_available: 1, agents_on_call: 4, ...o,
})

test('the four figures, in the order the screen shows them', () => {
  assert.deepEqual(QUEUE_FIGURES.map((f) => f.key), ['waiting', 'agents_logged_in', 'agents_available', 'agents_on_call'])
})

test('no function on the database: no block, not an empty one', () => {
  const b = buildQueues(null, [PBX], AT)
  assert.equal(b.present, false)
})

test('one row per queue, in channel order then by name, and never a total', () => {
  const b = buildQueues([
    row({ queue_ref: 'soporte' }), row({ queue_ref: 'ventas' }),
    row({ channel_id: WA.id, queue_ref: 'aaa' }),
  ], [WA, PBX], AT)
  assert.equal(b.present, true)
  if (!b.present) return
  assert.deepEqual(b.queues.map((q) => [q.channel.name, q.queue_ref]), [['WhatsApp', 'aaa'], ['PBX', 'soporte'], ['PBX', 'ventas']])
  // Two queues of the same PBX are not summed (the FR-20 defect).
  assert.equal('total' in b, false)
  assert.deepEqual(b.declaredBy, ['PBX'])
})

test('a row of a channel outside the selection is dropped', () => {
  const b = buildQueues([row({ channel_id: WA.id })], [PBX], AT)
  assert.ok(b.present && b.queues.length === 0)
})

test('the instant asked is the window end, never later than now', () => {
  const now = new Date('2026-12-01T15:02:00Z')
  assert.equal(queueAt(new Date('2026-12-01T15:05:00Z'), now).toISOString(), now.toISOString())
  assert.equal(queueAt(AT, now).toISOString(), AT.toISOString())
})

test('an observed figure is painted as it is, and 0 is a zero', () => {
  assert.deepEqual(paintQueueFigure(row({}), 'waiting', 'viewer'), { tone: 'value', text: '2' })
  assert.equal(paintQueueFigure(row({ waiting: 0 }), 'waiting', 'viewer').tone, 'zero')
  assert.equal(paintQueueFigure(row({ waiting: 0 }), 'waiting', 'viewer').text, '0')
})

test('a figure the snapshot did not carry is «—», never 0 (PR-10)', () => {
  const v = paintQueueFigure(row({ agents_on_call: null }), 'agents_on_call', 'viewer')
  assert.equal(v.text, '—')
  assert.equal(v.tone, 'noRow')
  const t = paintQueueFigure(row({ agents_on_call: null }), 'agents_on_call', 'technical')
  assert.match(t.title ?? '', /no trae/)
})

test('a stale snapshot has no figures, and says so', () => {
  const stale = row({ state: 'not_observed', reasons: ['snapshot_stale'], waiting: null, agents_logged_in: null,
    agents_available: null, agents_on_call: null, observed_at: new Date('2026-12-01T13:00:00Z') })
  for (const f of QUEUE_FIGURES) assert.equal(paintQueueFigure(stale, f.key, 'viewer').text, '—')
  assert.equal(queueSeen(stale, AT, 'viewer').text, 'Sin foto reciente')
  assert.equal(queueSeen(stale, AT, 'viewer').tone, 'noRow')
  assert.match(queueSeen(stale, AT, 'technical').text, /snapshot_stale/)
  assert.match(queueSeen(stale, AT, 'technical').text, /2026-12-01T13:00:00/)
})

test('an observed snapshot says how old it is, with no instant for a viewer', () => {
  assert.equal(queueSeen(row({}), AT, 'viewer').text, 'hace 3 min')
  assert.equal(queueSeen(row({ observed_at: new Date('2026-12-01T14:59:30Z') }), AT, 'viewer').text, 'hace menos de 1 min')
  assert.doesNotMatch(queueSeen(row({}), AT, 'viewer').text, /\d{4}-\d\d-\d\dT/)
  assert.match(queueSeen(row({}), AT, 'technical').text, /2026-12-01T14:57:00/)
})

test('an empty block says why: no channel has a queue, or no snapshot in 24 h', () => {
  const none = buildQueues([], [WA], AT)
  assert.ok(none.present)
  if (!none.present) return
  assert.equal(queueEmpty(none, 'viewer', 1).tone, 'notMeasured')
  assert.match(queueEmpty(none, 'viewer', 1).text, /No se mide en este canal/)
  assert.match(queueEmpty(none, 'technical', 1).text, /capacidad queue/)
  const quiet = buildQueues([], [PBX], AT)
  assert.ok(quiet.present)
  if (!quiet.present) return
  assert.match(queueEmpty(quiet, 'viewer', 1).text, /24 horas/)
  assert.match(queueEmpty(quiet, 'technical', 1).text, /PBX/)
})
