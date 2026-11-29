// The Slice 7 pages, rendered as they ship (app/bob/drilldown/**/page.tsx), as a
// viewer and as admin. Only the gate and the two reads are stubs (render-pages.ts);
// the role, the painting and the markers go through the pages as they do in the box.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pageUrl, registerPageHooks } from './render-pages.ts'
import type { Channel } from './matrix.ts'
import type { ActorCell, AlertRow, CellDetail, Marker, Unattributed } from './drilldown.ts'
import type { ActorInfo } from './drilldown-reader.ts'

registerPageHooks()

const ORG = '00000000-0000-4000-8000-000000000000'
process.env.BOB_ORG_ID = ORG
const CH = '11111111-1111-4111-8111-111111111111'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const [ON, OFF, NONE] = [
  'aaaaaaaa-5555-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000003',
]

const channel: Channel = {
  id: CH, name: 'Canal Demo', type: 'whatsapp', lag_seconds: 0, idle_bound_seconds: null, capabilities: ['resolution'],
}
const b = (i: number) => new Date(Date.UTC(2026, 10, 18, 14, 5 * i))
const cell = (actor_id: string, i: number, over: Partial<ActorCell>): ActorCell => ({
  actor_id, channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(i),
  state: 'observed', reasons: [], value: 1, provisional: false, liveness_source: 'traffic', ...over,
})
const actor = (id: string, name: string | null, display_id: string): ActorInfo =>
  ({ id, actor_type: 'human', display_name: name, display_id, identity_rung: 'identified' })

const alert: AlertRow = {
  alert_id: '99999999-9999-4999-8999-999999999999', alert_type: 'threshold_breach', severity: 'warning',
  created_at: b(2), escalates_alert_id: null, channel_id: CH, actor_type: 'human', bucket_start: b(0),
  value_at_firing: 12, value_now: 9, bound: 10, rebuilt_after_firing: true,
}
const markers: Marker[] = [
  { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(0), rebuilt_at: new Date('2026-11-18T14:35:00Z'), unvouched: false },
  { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(1), rebuilt_at: null, unvouched: true },
  { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(2), rebuilt_at: null, unvouched: false },
]
const unattributed: Unattributed[] = [
  { channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(0), reasons: ['unattributed'], value: 3, provisional: false },
]

const DRILL = {
  orgId: ORG, present: true, metric: 'resolved', actorType: 'human', selected: [channel],
  window: { from: b(0), to: b(6), channelIds: [CH] },
  actors: [actor(ON, 'Ana Demo', 'H-001'), actor(OFF, null, 'H-002'), actor(NONE, 'Beto Demo', 'H-003')],
  cells: [
    cell(ON, 0, { value: 0, reasons: ['none_observed'], liveness_source: 'shift' }),
    cell(ON, 1, { value: 2 }),
    cell(OFF, 0, { state: 'off_shift', reasons: ['not_on_shift'], value: null, liveness_source: null }),
    cell(NONE, 0, { state: 'not_observed', reasons: ['no_actor_row'], value: null, liveness_source: null }),
  ],
  unattributed, markers, alerts: [alert],
}

const DETAIL: CellDetail = {
  channel_id: CH, metric: 'resolved', actor_type: 'human', bucket_start: b(0), state: 'observed', reasons: [],
  value: 5, provisional: false, liveness_source: 'traffic', sealed: true, computed_at: new Date('2026-11-18T14:35:00Z'),
  source_watermark: new Date('2026-11-18T14:05:00Z'), feeder_version: 'feeder-1', lag_seconds: null,
  affected_frame: { tenant_slug: 'tenant-demo', source_key: 'tenant-demo.wa', from: b(0).toISOString(), to: b(1).toISOString(), metric_id: 'resolved', actor_type: 'human' },
  rebuilt_at: new Date('2026-11-18T14:35:00Z'), unvouched: true,
}
const BUCKET = { orgId: ORG, present: true, channel, metric: 'resolved', actorType: 'human', bucket: b(0), detail: DETAIL, alerts: [alert] }

type Page = (p: { searchParams: Promise<Record<string, string>> }) => Promise<ReactElement>
const g = globalThis as { __bobGate?: unknown; __bobRead?: unknown }

async function render(screen: string, role: string, read: unknown, search: Record<string, string> = {}): Promise<string> {
  g.__bobGate = { role }
  g.__bobRead = read
  const { default: page } = await import(pageUrl(screen)) as { default: Page }
  const el = await page({ searchParams: Promise.resolve({ metric: 'resolved', actor_type: 'human', channel: CH, bucket: b(0).toISOString(), ...search }) })
  return renderToStaticMarkup(createElement(() => el))
}

const withoutHrefs = (html: string) => html.replace(/ href="[^"]*"/g, '')
const VIEWER_NEVER: [string, RegExp][] = [
  ['un uuid', UUID], ['proj_', /proj_/], ['watermark', /watermark/i], ['lag_seconds', /lag_seconds/], ['capacidad', /capacidad/i],
  ['Slice', /slice/i], ['un instante ISO', /\d{4}-\d\d-\d\dT\d\d:/], ['bucket', /bucket/i], ['sellar', /sellar/i],
  ['unvouched', /unvouched/i], ['coverage', /coverage/i], ['sin fila', /sin fila/i], ['feeder', /feeder/i], ['H-001', /H-00\d/],
]

// ── The actor level ──────────────────────────────────────────────────────────

test('actor level, technical: the derived zero, the em dash, the remainder and the markers', async () => {
  const html = await render('drilldown', 'admin', DRILL)
  assert.match(html, /Ana Demo/)
  assert.match(html, /Beto Demo/)
  assert.match(html, /H-002/) // no display_name: the technical audience reads the id
  assert.match(html, /Fuera de turno/)
  // The actor with no row and no shift to derive from is an em dash, and the
  // only zero on the page is the one the database derived for Ana's bucket.
  const beto = html.slice(html.indexOf('Beto Demo'))
  assert.match(beto.slice(0, beto.indexOf('</tr>')), />—</)
  assert.match(html, /3 no atribuidos a un agente/)
  assert.match(html, /reconstruido a las 14:35 UTC, después de sellarse este bucket/)
  assert.match(html, />unvouched</)
})

test('actor level: the alert shows the figure at firing next to the current one', async () => {
  const html = await render('drilldown', 'admin', DRILL)
  assert.match(html, /Cifra al disparar: <b>12<\/b>/)
  assert.match(html, /Cifra actual: <b>9<\/b>/)
  assert.match(html, /reconstruy/)
})

test('actor level, viewer: the same facts without the jargon, and the same figures', async () => {
  const html = await render('drilldown', 'viewer', DRILL)
  assert.match(html, /Ana Demo/)
  assert.match(html, /Fuera de turno/)
  assert.match(html, /3 sin atribuir a un agente/)
  assert.match(html, /reconstruido a las 14:35 UTC, después de cerrarse este periodo/)
  assert.match(html, /Cifra al disparar: <b>12<\/b>/)
  assert.ok(!html.includes(ORG), 'the organization id reaches a viewer')
  const seen = withoutHrefs(html)
  for (const [name, re] of VIEWER_NEVER) assert.doesNotMatch(seen, re, `${name} visible to a viewer`)
  // An actor with no name is not named by its id for a viewer.
  assert.match(seen, /Sin nombre/)
})

test('actor level: the markers only appear where the database put them', async () => {
  const none = { ...DRILL, markers: markers.map((m) => ({ ...m, rebuilt_at: null, unvouched: false })), alerts: [] }
  const html = await render('drilldown', 'admin', none)
  assert.doesNotMatch(html, /reconstruido/)
  assert.doesNotMatch(html, /unvouched/)
})

test('actor level: unvouched is not painted next to a rebuilt marker the database did not flag', async () => {
  const onlyRebuilt = { ...DRILL, markers: markers.map((m) => ({ ...m, unvouched: false })) }
  const html = await render('drilldown', 'admin', onlyRebuilt)
  assert.match(html, /reconstruido/)
  assert.doesNotMatch(html, /unvouched/)
  const bucket = await render('drilldown/bucket', 'admin', { ...BUCKET, detail: { ...DETAIL, unvouched: false } })
  assert.doesNotMatch(bucket, /unvouched/)
})

test('actor level: actors that add up to more than the channel show the negative figure', async () => {
  const exceeds: Unattributed = { ...unattributed[0], reasons: ['actor_sum_exceeds_channel'], value: -2 }
  const html = await render('drilldown', 'admin', { ...DRILL, unattributed: [exceeds] })
  assert.match(html, /los actores suman 2 más que el canal/)
  assert.doesNotMatch(html, /no atribuidos a un agente/)
})

test('actor level: a database without Slice 7 says so instead of painting', async () => {
  const html = await render('drilldown', 'admin', { ...DRILL, present: false, cells: [], markers: [], alerts: [], unattributed: [] })
  assert.match(html, /no tiene el detalle por actor/)
  const viewer = await render('drilldown', 'viewer', { ...DRILL, present: false, cells: [], markers: [], alerts: [], unattributed: [] })
  assert.doesNotMatch(withoutHrefs(viewer), /Slice/)
  assert.match(viewer, /no está disponible/)
})

test('actor level: no cells is said, not painted as a table of zeros', async () => {
  const html = await render('drilldown', 'viewer', { ...DRILL, cells: [], markers: [], unattributed: [], alerts: [] })
  assert.match(html, /No hay celdas por agente/)
  assert.doesNotMatch(html, />0</)
})

test('actor level: a bad cell or an unknown channel is a 404, not a page', async () => {
  await assert.rejects(render('drilldown', 'admin', DRILL, { actor_type: 'admin' }), /NEXT_NOT_FOUND/)
  await assert.rejects(render('drilldown', 'admin', DRILL, { metric: '' }), /NEXT_NOT_FOUND/)
})

// ── The bucket ───────────────────────────────────────────────────────────────

test('bucket, technical: state, provenance, the undeclared lag and both markers', async () => {
  const html = await render('drilldown/bucket', 'admin', BUCKET)
  assert.match(html, /Observado/)
  assert.match(html, /lag no declarado/)
  assert.doesNotMatch(html, /lag <b>0/)
  assert.match(html, /feeder-1/)
  assert.match(html, /reconstruido a las 14:35 UTC, después de sellarse este bucket/)
  assert.match(html, />unvouched</)
  assert.match(html, /Cifra al disparar: <b>12<\/b>/)
  assert.match(html, /tenant-demo/) // the frame for affected_members
})

test('bucket, viewer: the figure, the marker and the alert, with none of the provenance', async () => {
  const html = await render('drilldown/bucket', 'viewer', BUCKET)
  assert.match(html, />5</)
  assert.match(html, /reconstruido a las 14:35 UTC, después de cerrarse este periodo/)
  assert.match(html, /Cifra al disparar: <b>12<\/b>/)
  const seen = withoutHrefs(html)
  for (const [name, re] of VIEWER_NEVER) assert.doesNotMatch(seen, re, `${name} visible to a viewer`)
})

test('bucket: a cell that was not observed prints its state, never the figure that rides with it', async () => {
  const d = { ...DETAIL, state: 'not_observed', reasons: ['no_actor_row'], value: 0, rebuilt_at: null, unvouched: false, sealed: null, computed_at: null }
  for (const role of ['admin', 'viewer']) {
    const html = await render('drilldown/bucket', role, { ...BUCKET, detail: d, alerts: [] })
    assert.match(html, />—</, role)
    assert.doesNotMatch(html, />0</, role)
  }
})

test('bucket: the alert\'s current figure is the em dash when the cell has none', async () => {
  const html = await render('drilldown/bucket', 'admin', { ...BUCKET, alerts: [{ ...alert, value_now: null, rebuilt_after_firing: false }] })
  assert.match(html, /Cifra actual: <b>—<\/b>/)
})

test('bucket: no cell returned says so', async () => {
  const html = await render('drilldown/bucket', 'viewer', { ...BUCKET, detail: null, alerts: [] })
  assert.match(html, /No hay datos de este periodo/)
})

// ── The way in ───────────────────────────────────────────────────────────────

test('the Performance matrix links its per-actor cells to the drill-down, and only the ones that have one', async () => {
  const perf = {
    orgId: ORG, channels: [channel], selected: [channel],
    window: { from: b(0), to: b(6), channelIds: [CH] }, watermark: b(6),
    counts: [{ key: 'resolved', actor_type: 'human', rows: 2, value: 5, open: 0 }], responseTimes: [], presence: [],
    cells: [{ metric: 'resolved', actor_type: 'human', state: 'observed', reasons: [], value: 5, provisional: false, coverage: { n: 1, m: 1, excluded: [] } }],
  }
  const html = await render('performance', 'admin', perf)
  const links = [...html.matchAll(/href="(\/bob\/drilldown\?[^"]*)"/g)].map((m) => new URL(m[1].replaceAll('&amp;', '&'), 'http://x').searchParams)
  assert.ok(links.some((p) => p.get('metric') === 'resolved' && p.get('actor_type') === 'human'), 'resolved/human has no way in')
  // Response time is a duration: it has no per-actor cell, so no link.
  assert.ok(!links.some((p) => p.get('metric') === 'response_time'))
  // Without Slice 3 there is nothing to drill into.
  const without = await render('performance', 'admin', { ...perf, cells: null })
  assert.doesNotMatch(without, /\/bob\/drilldown/)
})
