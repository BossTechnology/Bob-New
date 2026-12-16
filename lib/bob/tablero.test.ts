// BOB-50: what the dashboard derives from what was read. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelIcon, durationParts, interactionsView, rendimientoView, sentimientoView, shares, type TableroRead } from './tablero.ts'
import { existsSync } from 'node:fs'
import type { Channel } from './matrix.ts'
import { alertasAbiertas, nivelesDe } from './tablero-alertas.ts'
import { conCanal, elegidos, leerFiltros } from './tablero-filtros.ts'
import type { StatusRow } from './thresholds.ts'
import type { RollupRow, SourceName } from './sentiment.ts'

const channel = (id: string, type = 'chat'): Channel =>
  ({ id, name: `Canal ${id}`, type, lag_seconds: null, idle_bound_seconds: null, capabilities: ['resolution'] })
const A = channel('a', 'whatsapp'), B = channel('b', 'voice'), C = channel('c')
const d = (channel_id: string, n: number, sum_ms: number) => ({ channel_id, rows: 1, n, sum_ms, open: 0 })
const read = (over: Partial<TableroRead> = {}): TableroRead => ({
  channels: [A, B, C], selected: [A, B, C],
  window: { from: new Date('2026-01-15T10:00:00Z'), to: new Date('2026-01-15T11:00:00Z'), channelIds: ['a', 'b', 'c'] },
  watermark: new Date('2026-01-15T10:55:00Z'),
  durations: [d('a', 3, 1_800_000), d('b', 0, 0)], previous: [d('a', 2, 600_000)], cells: null,
  counts: [], responseTimes: [], totals: null, available: null, sentiment: null, status: null, ...over,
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
  assert.equal(b.average.value.text, '—')
  assert.equal(b.average.unit, '')
  assert.equal(b.average.trend, null)
  assert.deepEqual(b.channels.map((c) => [c.id, c.checked]), [['b', true], ['a', false], ['c', false]])
  assert.equal(b.activos, '1 de 3 canales activos')
})

test('no average is made up, and no arrow without a window before', () => {
  assert.equal(interactionsView(read({ durations: [] }), 'viewer').average.value.text, '—')
  assert.equal(interactionsView(read({ previous: [] }), 'viewer').average.trend, null)
})

test('a viewer reads no jargon; an analyst finds the technical reading in the tooltip', () => {
  const viewer = interactionsView(read(), 'viewer').channels.find((c) => c.id === 'c')!.count
  assert.doesNotMatch(`${viewer.text} ${viewer.title}`, /fila|proyec/)
  assert.match(interactionsView(read(), 'technical').channels.find((c) => c.id === 'c')!.count.title ?? '', /fila/)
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

const five = (v: number[] | null) => Object.fromEntries(['s0', 's1', 's2', 's3', 's4'].map((k, i) => [k, v ? v[i] : null])) as RollupRow['counts']
const source = (name: SourceName, over: Partial<RollupRow>): RollupRow => ({
  source: name, state: 'observed', reasons: [], provisional: false, counts: five(null), labelled: null, shares: five(null), blend_partial: null, ...over,
})

test('each sentiment source draws its own stems; the percentage under a state is the blend', () => {
  const v = sentimientoView(read({ sentiment: [
    source('orga', { counts: five([1, 1, 4, 3, 1]), labelled: 10 }),
    source('meca', { counts: five([0, 0, 2, 0, 0]), labelled: 2 }),
    source('blended', { shares: five([0.05, 0.05, 0.7, 0.15, 0.05]) }),
  ] }), 'viewer')
  assert.equal(v.kind, 'estados')
  if (v.kind !== 'estados') return
  assert.equal(v.estados[2].orga?.share, 0.4)
  assert.equal(v.estados[2].meca?.share, 1)
  assert.equal(v.estados[2].mezcla.text, '70 %')
  assert.match(v.estados[2].orga?.title ?? '', /ORGA: 40 % · 4 lecturas/)
  assert.deepEqual(v.notas, [])
})

test('without a blend the percentage is «—», and a source without readings says so', () => {
  const v = sentimientoView(read({ sentiment: [
    source('orga', { counts: five([0, 0, 1, 0, 0]), labelled: 1 }),
    source('meca', { labelled: 0 }),
  ] }), 'viewer')
  if (v.kind !== 'estados') return assert.fail('expected states')
  assert.equal(v.estados[2].mezcla.text, '—')
  assert.equal(v.estados[2].meca, null)
  assert.deepEqual(v.notas.map((n) => n.text), ['MECA: Sin lecturas'])
})

test('no Slice 4, or a failed read, is «sin dato» and never zeros', () => {
  for (const sentiment of [null, 'unreadable' as const]) assert.equal(sentimientoView(read({ sentiment }), 'viewer').kind, 'sin_dato')
})

const status = (metric: string, actor_type: string | null, st: StatusRow['status'], proximity_pct: 10 | 20 | null = null, over: Partial<StatusRow> = {}): StatusRow => ({
  threshold_id: 't', subject_key: `${metric}:${actor_type}:${over.channel_id ?? 'a'}`, channel_id: 'a', metric, actor_type,
  bucket_start: new Date('2026-01-15T10:50:00Z'), status: st, side: null, bound: null, value: null, severity: null,
  proximity_pct, sealed: true, in_peak_window: false, reasons: [], ...over,
})

test('each cell wears its status and the row total its worst part', () => {
  const r = row('resolved', {
    counts: [count('resolved', 'asa', 3), count('resolved', 'human', 1)],
    status: [status('resolved', 'asa', 'near', 20), status('resolved', 'human', 'breach'), status('resolved', 'user', 'breach')],
  })
  // The user cell holds no figure, so it takes no colour.
  assert.deepEqual(r.nivel, { total: 'roto', asa: 'lento', human: 'roto' })
})

test('near within 10 % beats fast; a later bucket that was not evaluated keeps the breach', () => {
  const later = { bucket_start: new Date('2026-01-15T10:55:00Z') }
  const n = nivelesDe([
    status('escalations', 'asa', 'near', 10),
    status('abandoned', 'asa', 'breach'), status('abandoned', 'asa', 'not_evaluated', null, later),
    status('disambiguation', 'asa', 'breach'), status('disambiguation', 'asa', 'ok', null, later),
  ])
  assert.equal(n.celda.get('escalations:asa'), 'rapido')
  assert.equal(n.celda.get('abandoned:asa'), 'roto')
  assert.equal(n.celda.get('disambiguation:asa'), undefined)
})

test('only counts are coloured until the engine evaluates the other measures', () => {
  assert.equal(nivelesDe([status('response_time', 'asa', 'breach')]).fila.size, 0)
})

test('an alert is open until a recovery is the newest word on its subject', () => {
  const a = (id: string, subject_key: string | null, alert_type: string) => ({ id, subject_key, alert_type })
  assert.equal(alertasAbiertas([a('4', 'x', 'recovery'), a('3', 'y', 'escalation'), a('2', 'x', 'upper'), a('1', 'y', 'upper'), a('0', null, 'upper')]), 2)
})

test('with no channel chosen everything reads zero (FR-03)', () => {
  const none = read({ selected: [], counts: [count('resolved', 'asa', 3)] })
  assert.equal(interactionsView(none, 'viewer').average.value.text, '0')
  for (const r of rendimientoView(none, 'viewer')) {
    assert.deepEqual([r.cells.user.text, r.cells.asa.text, r.cells.human.text], ['0', '0', '0'], r.id)
    assert.deepEqual(r.nivel, {}, r.id)
  }
  const s = sentimientoView(none, 'viewer')
  assert.ok(s.kind === 'estados' && s.estados.every((e) => e.mezcla.text === '0 %' && !e.orga && !e.meca))
})

test('the URL names the period and the channels', () => {
  assert.deepEqual(leerFiltros({}).q, { range: 'now', tz: undefined })
  assert.deepEqual(leerFiltros({ periodo: 'semana', tz: '300' }), { periodo: 'semana', vivo: false, q: { range: 'week', tz: '300' }, canales: null })
  assert.deepEqual(leerFiltros({ periodo: 'personalizado', desde: 'x', hasta: 'y' }).q, { from: 'x', to: 'y' })
  assert.equal(leerFiltros({ periodo: 'nada' }).periodo, 'ahora')
  assert.deepEqual(leerFiltros({ canales: 'ninguno' }).canales, [])
  assert.deepEqual(elegidos([A, B], []), [])
  assert.deepEqual(elegidos([A, B], ['b', 'zz']), [B])
  assert.deepEqual(elegidos([A, B], ['zz']), [A, B])
})

test('ticking a channel rewrites only the channels of the URL', () => {
  assert.equal(conCanal('periodo=hoy', ['a', 'b'], ['a', 'b'], 'a'), 'periodo=hoy&canales=b')
  assert.equal(conCanal('periodo=hoy&canales=b', ['a', 'b'], ['b'], 'b'), 'periodo=hoy&canales=ninguno')
  assert.equal(conCanal('periodo=hoy&canales=b', ['a', 'b'], ['b'], 'a'), 'periodo=hoy')
})

test('a duration colours Tiempo Prom. only on a base that limits it in seconds', () => {
  const rows = [status('interaction_duration', null as unknown as string, 'breach')]
  assert.equal(nivelesDe(rows).fila.get('interaction_duration'), undefined)
  assert.equal(nivelesDe(rows, ['interaction_duration']).fila.get('interaction_duration'), 'roto')
})

const resp = (actor_type: 'asa' | 'human', n: number, sum_ms: number) => ({ actor_type, rows: 1, n, sum_ms, open: 0 })

test('response time wears its limit on the actor it belongs to (BOB-50)', () => {
  const r = row('response_time', {
    responseTimes: [resp('asa', 2, 20_000), resp('human', 1, 600_000)], duraciones: ['response_time'],
    status: [status('response_time', 'asa', 'near', 10), status('response_time', 'human', 'breach')],
  })
  assert.deepEqual(r.nivel, { asa: 'rapido', human: 'roto' })
})

test('a response time with no samples says there is no data, and wears no colour', () => {
  const r = row('response_time', {
    responseTimes: [resp('asa', 0, 0)], duraciones: ['response_time'], status: [status('response_time', 'asa', 'breach')],
  })
  assert.equal(r.cells.asa.text, '—')
  assert.deepEqual(r.nivel, {})
})
