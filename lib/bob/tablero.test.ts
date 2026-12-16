// BOB-50: what the dashboard derives from what was read. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelIcon, durationParts, interactionsView, type TableroRead } from './tablero.ts'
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
  durations: [d('a', 3, 1_800_000), d('b', 0, 0)], previous: [d('a', 2, 600_000)], cells: null, ...over,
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
