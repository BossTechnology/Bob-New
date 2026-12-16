// BOB-50: what the dashboard derives from what was read. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelIcon, durationParts, interactionsView, rendimientoView, shares, type TableroRead } from './tablero.ts'
import { existsSync } from 'node:fs'
import type { Channel } from './matrix.ts'

const channel = (id: string, type = 'chat'): Channel =>
  ({ id, name: `Canal ${id}`, type, lag_seconds: null, idle_bound_seconds: null, capabilities: ['resolution'] })
const A = channel('a', 'whatsapp'), B = channel('b', 'voice'), C = channel('c')
const d = (channel_id: string, n: number, sum_ms: number) => ({ channel_id, rows: 1, n, sum_ms, open: 0 })
const read = (over: Partial<TableroRead> = {}): TableroRead => ({
  channels: [A, B, C], selected: [A, B, C],
  window: { from: new Date('2026-01-15T10:00:00Z'), to: new Date('2026-01-15T11:00:00Z'), channelIds: ['a', 'b', 'c'] },
  watermark: new Date('2026-01-15T10:55:00Z'),
  durations: [d('a', 3, 1_800_000), d('b', 0, 0)], previous: [d('a', 2, 600_000)], cells: null,
  counts: [], responseTimes: [], totals: null, available: null, ...over,
})

test('each channel reads its own closed conversations: a figure, a written zero, or no row', () => {
  const v = interactionsView(read(), 'viewer')
  assert.deepEqual(v.channels.map((c) => [c.id, c.count.text, c.count.tone]),
    [['a', '3', 'value'], ['b', '0', 'zero'], ['c', '—', 'noRow']])
})

test('the average is over the chosen channels, with its arrow against the window before', () => {
  const v = interactionsView(read(), 'viewer')
  assert.equal(v.average.value.text, '10')
  assert.equal(v.average.unit, 'min')
  assert.equal(v.average.trend, 'sube')
  // Only b chosen: it closed nothing, so there is no average, no unit and no arrow.
  const b = interactionsView(read({ selected: [B] }), 'viewer')
  assert.equal(b.average.value.text, '0')
  assert.equal(b.average.unit, '')
  assert.equal(b.average.trend, null)
  assert.deepEqual(b.channels.map((c) => c.checked), [false, true, false])
})

test('no average is made up, and no arrow without a window before', () => {
  assert.equal(interactionsView(read({ durations: [] }), 'viewer').average.value.text, '—')
  assert.equal(interactionsView(read({ previous: [] }), 'viewer').average.trend, null)
})

test('a viewer reads no jargon; an analyst finds the technical reading in the tooltip', () => {
  const viewer = interactionsView(read(), 'viewer').channels[2].count
  assert.doesNotMatch(`${viewer.text} ${viewer.title}`, /fila|proyec/)
  assert.match(interactionsView(read(), 'technical').channels[2].count.title ?? '', /fila/)
})

test('durations read in seconds under a minute and in minutes above', () => {
  assert.deepEqual(durationParts(30_000), { value: '30', unit: 's' })
  assert.deepEqual(durationParts(90_000), { value: '1.5', unit: 'min' })
  assert.deepEqual(durationParts(900_000), { value: '15', unit: 'min' })
})

test('every channel icon the code can name exists', () => {
  for (const type of ['whatsapp', 'voice', 'chat', 'website', 'app', 'bot', 'email', 'social', 'tickets', 'google', 'reddit', 'retail', 'other']) {
    assert.ok(existsSync(`public${channelIcon(type)}`), type)
  }
})

const count = (key: string, actor_type: 'user' | 'asa' | 'human' | 'arep', value: number) => ({ key, actor_type, rows: 1, value, open: 0 })
const row = (id: string, over: Partial<TableroRead>) => rendimientoView(read(over), 'viewer').find((r) => r.id === id)!

test('shares add up to 100', () => {
  assert.deepEqual(shares([1, 1, 1]), [34, 33, 33])
  assert.deepEqual(shares([23, 60, 17]), [23, 60, 17])
  assert.equal(shares([2, 3, 2])!.reduce((s, v) => s + v, 0), 100)
  assert.equal(shares([0, 0, 0]), null)
})

test('a count row reads its total and each visible actor share; AREP has no column', () => {
  const r = row('resolved', { counts: [count('resolved', 'user', 1), count('resolved', 'asa', 1), count('resolved', 'human', 1), count('resolved', 'arep', 5)] })
  assert.equal(r.total.text, '8')
  assert.deepEqual(Object.keys(r.cells), ['user', 'asa', 'human'])
  assert.deepEqual([r.cells.user.text, r.cells.asa.text, r.cells.human.text], ['34%', '33%', '33%'])
  assert.match(r.cells.user.title ?? '', /^1 en el periodo/)
})

test('an actor with no row takes no part of the 100 and is not painted as 0', () => {
  const r = row('resolved', { counts: [count('resolved', 'asa', 4)] })
  assert.deepEqual([r.cells.user.text, r.cells.asa.text, r.cells.human.text], ['—', '100%', '—'])
})

test('all written zeros stay zeros, without a percentage', () => {
  const r = row('resolved', { counts: [count('resolved', 'user', 0), count('resolved', 'asa', 0)] })
  assert.deepEqual([r.total.text, r.cells.user.text, r.cells.asa.text], ['0', '0', '0'])
})

test('response time reads per actor with no total, and quality says there is no data', () => {
  const times = [{ actor_type: 'asa' as const, rows: 1, n: 2, sum_ms: 240_000, open: 0 }]
  const t = row('response_time', { responseTimes: times })
  assert.equal(t.cells.asa.text, '2.0 min')
  assert.equal(t.total.tone, 'empty')
  const q = row('quality', {})
  assert.equal(q.total.text, 'Sin dato')
  assert.equal(q.cells.asa.text, '—')
})

test('every row icon exists', () => {
  for (const r of rendimientoView(read(), 'viewer')) if (r.icon) assert.ok(existsSync(`public${r.icon}`), r.id)
})
