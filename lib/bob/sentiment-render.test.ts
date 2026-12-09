// The Slice 4 screen, rendered as it ships (app/bob/sentiment/view.tsx), as
// admin and as a viewer. The view takes what readSentimentScreen returns, so
// the figures here are the ones the base decided; what is pinned is how they
// are painted, that absent is never a zero, and who may edit the weight.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { registerPageHooks } from './render-pages.ts'
import type { Channel } from './matrix.ts'
import type { SentimentScreen } from './sentiment-db.ts'
import type { PanelRow, RollupRow, SentimentCounts } from './sentiment.ts'

registerPageHooks()

const ORG = '00000000-0000-4000-8000-000000000000'
const CH = '11111111-1111-4111-8111-111111111111'
const CH2 = '22222222-2222-4222-8222-222222222222'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const at = (min: number) => new Date(Date.UTC(2026, 10, 25, 10, min))

const none: SentimentCounts = { s0: null, s1: null, s2: null, s3: null, s4: null }
const c = (v: number[]): SentimentCounts => ({ s0: v[0], s1: v[1], s2: v[2], s3: v[3], s4: v[4] })
const channel = (id: string, name: string): Channel => ({ id, name, type: 'chat', lag_seconds: 60, idle_bound_seconds: null, capabilities: [] })

const panel = (over: Partial<PanelRow>): PanelRow => ({
  channel_id: CH, source: 'orga', bucket_start: at(0), state: 'observed', reasons: [], provisional: false,
  counts: c([5, 0, 3, 0, 0]), labelled: 8, shares: none, closing: none,
  abstained: 1, classifier_down: 0, label_missing: 1, customer_turns: 10, ...over,
})
const roll = (over: Partial<RollupRow>): RollupRow => ({
  source: 'orga', state: 'observed', reasons: [], provisional: false,
  counts: c([5, 0, 3, 0, 0]), labelled: 8, shares: none, blend_partial: null, ...over,
})

const MECA_OFF = { state: 'not_configured' as const, reasons: ['capability_not_declared:meca_rum'], counts: none, labelled: null }

const SCREEN = (over: Partial<SentimentScreen> = {}): SentimentScreen => ({
  orgId: ORG, present: true, weight: null, weightUpdatedAt: null,
  channels: [channel(CH, 'Canal Demo')], selected: [channel(CH, 'Canal Demo')], watermark: at(60),
  window: { from: at(0), to: at(60), channelIds: [CH] },
  rollup: [roll({}), roll({ source: 'meca', ...MECA_OFF })],
  panel: [
    panel({}),
    panel({ source: 'meca', ...MECA_OFF, abstained: null, classifier_down: null, label_missing: null, customer_turns: null }),
    // a sealed bucket with no row: absent, never a zero distribution
    panel({ bucket_start: at(5), state: 'not_observed', reasons: ['no_liveness'], counts: none, labelled: null,
      abstained: null, classifier_down: null, label_missing: null, customer_turns: null }),
    panel({ bucket_start: at(5), source: 'meca', ...MECA_OFF, abstained: null, classifier_down: null, label_missing: null, customer_turns: null }),
    // observed with nothing labelled: «Sin lecturas», and a real 0 of customer turns
    panel({ bucket_start: at(10), counts: c([0, 0, 0, 0, 0]), labelled: 0, reasons: ['none_observed'],
      abstained: 0, classifier_down: 0, label_missing: 0, customer_turns: 0, provisional: true }),
  ],
  ...over,
})

const render = async (props: Record<string, unknown>) => {
  const m = await import(pathToFileURL(resolve('app/bob/sentiment/view.tsx')).href)
  return renderToStaticMarkup(createElement(m.SentimentView, props))
}
const withoutHrefs = (html: string) => html.replace(/ href="[^"]*"/g, '')
const body = (html: string) => html.replace(/<nav class="channels">[\s\S]*?<\/nav>/g, '')

test('admin: the five states with counts and shares, the failures beside them, MECA not configured, the weight editor', async () => {
  const html = await render({ a: 'technical', canEdit: true, read: SCREEN() })
  for (const st of ['s0', 's1', 's2', 's3', 's4']) assert.match(html, new RegExp(`>${st}<`), st)
  assert.match(html, /5<span class="share"> 63 %<\/span>/)
  for (const l of ['Abstenciones', 'Clasificador caído', 'Etiqueta perdida', 'Turnos del cliente']) assert.match(html, new RegExp(l))
  assert.match(html, /RUM \(MECA\)/)
  assert.match(html, /Sin lecturas/)
  assert.match(html, /Guardar peso/)
  assert.match(html, /Peso mecánico: NULL, sin mezcla/)
  // D55 is pending: said once, and no switch is drawn
  assert.match(html, /Pendiente de decisión \(D55\)/)
  assert.doesNotMatch(html, /sentiment_switch|type="checkbox"|role="switch"/)
  assert.equal(html.match(/D55/g)?.length, 1)
})

test('absent is not zero: a bucket with no row reads «—», and no share is drawn where nothing was labelled', async () => {
  const html = await render({ a: 'viewer', canEdit: false, read: SCREEN() })
  const rows = [...body(html).matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1])
  // ORGA's row with nothing across the five states and «Lecturas»
  const absent = rows.find((r) => /<td>ORGA<\/td><td colSpan="6">/.test(r))
  assert.ok(absent, 'the absent bucket is painted')
  assert.match(absent!, />—</)
  assert.doesNotMatch(absent!.replace(/title="[^"]*"/g, ''), />0</, 'an absent bucket shows a 0')
  const nothing = rows.find((r) => r.includes('Sin lecturas'))!
  assert.doesNotMatch(nothing, /%/, 'labelled = 0 has no share')
  assert.match(nothing, /<sup[^>]*>\*<\/sup>/, 'a provisional bucket is marked')
})

test('a viewer: the same figures, no editor, no jargon, MECA «No se mide aquí» in gray', async () => {
  const html = await render({ a: 'viewer', canEdit: false, read: SCREEN({ weight: 0.25 }) })
  assert.doesNotMatch(body(html), /<form|<button|<input|<select/, 'a viewer edits nothing')
  for (const s of ['Enojado', 'Insatisfecho', 'Satisfecho', 'Contento', 'Feliz']) assert.match(html, new RegExp(s))
  // Henry, 2026-12-08 (BOB-20, decision 4): the gray of #86, never the red.
  const table = html.replace(/<p class="legend">[\s\S]*?<\/p>/g, '')
  assert.match(table, /<span class="[^"]*\bnotMeasured\b[^"]*"[^>]*>No se mide aquí<\/span>/)
  assert.doesNotMatch(table, /No activo/)
  assert.match(html, /<p class="legend">[\s\S]*<span class="[^"]*\bnotMeasured\b[^"]*">No se mide aquí<\/span>/, 'the legend names the gray')
  assert.match(html, /Mezcla: ORGA 75 %, MECA 25 %/)
  const seen = withoutHrefs(html)
  for (const [name, re] of [
    ['un uuid', UUID], ['s0–s4', />s[0-4]</], ['proj_', /proj_/], ['bob_', /bob_/], ['meca_rum', /meca_rum/],
    ['capacidad', /capacidad/i], ['D55', /D55/], ['Slice', /slice/i], ['bucket', /bucket/i], ['NULL', /NULL/],
    ['un instante ISO', /\d{4}-\d\d-\d\dT\d\d:/], ['abstained', /abstained/], ['org', new RegExp(ORG)],
  ] as [string, RegExp][]) assert.doesNotMatch(seen, re, `${name} visible to a viewer`)
})

test('the figures are the same for a viewer and for admin', async () => {
  // The period is painted in each audience's clock; the legends are words.
  const figures = (html: string) => [...withoutHrefs(body(html)).replace(/<p class="legend">.*?<\/p>/g, '')
    .replace(/<td class="period"[^>]*>[\s\S]*?<\/td>/g, '')
    .matchAll(/>(\d+)(?:<|\s)/g)].map((m) => m[1])
  const read = SCREEN({ weight: 0.25 })
  assert.deepEqual(figures(await render({ a: 'viewer', canEdit: false, read })), figures(await render({ a: 'technical', canEdit: false, read })))
})

test('with a weight: a blend line from the base\'s shares; NULL draws no blend line; 0 is a weight', async () => {
  const blended = roll({ source: 'blended', counts: none, labelled: null, shares: { s0: 0.5, s1: 0.125, s2: 0.25, s3: 0, s4: 0.125 } })
  const withW = await render({ a: 'technical', canEdit: false, read: SCREEN({ weight: 0.25, rollup: [roll({}), roll({ source: 'meca', ...MECA_OFF }), blended] }) })
  assert.match(withW, />Mezcla</)
  assert.match(withW, /50 %/)
  const without = await render({ a: 'technical', canEdit: false, read: SCREEN() })
  assert.doesNotMatch(without, />Mezcla</)
  const zero = await render({ a: 'viewer', canEdit: false, read: SCREEN({ weight: 0 }) })
  assert.match(zero, /ORGA 100 %/)
})

test('a blend that leaves channels out names them', async () => {
  const blended = roll({ source: 'blended', counts: none, labelled: null, shares: { s0: 0.5, s1: 0.5, s2: 0, s3: 0, s4: 0 }, blend_partial: [CH2] })
  const read = SCREEN({
    weight: 0.25, channels: [channel(CH, 'Canal Demo'), channel(CH2, 'Canal Web')],
    selected: [channel(CH, 'Canal Demo'), channel(CH2, 'Canal Web')], rollup: [roll({}), blended],
  })
  assert.match(await render({ a: 'viewer', canEdit: false, read }), /Sin mezcla en Canal Web/)
})

test('a base without Slice 4 is said, not painted as empty', async () => {
  const read = SCREEN({ present: false, rollup: [], panel: [] })
  assert.match(await render({ a: 'technical', canEdit: true, read }), /bob_sentiment_panel no existe en esta base/)
  const viewer = await render({ a: 'viewer', canEdit: false, read })
  assert.match(viewer, /todavía no está disponible/)
  assert.doesNotMatch(body(viewer), /<form/)
})
