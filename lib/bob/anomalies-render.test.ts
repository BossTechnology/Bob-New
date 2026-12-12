// The anomalies screen, rendered as it ships (app/bob/anomalies/view.tsx), as
// admin and as a viewer. What is pinned: a source that is absent is said, and
// is never painted as «no anomalies»; a viewer reads no table, column or
// engine name; the screen is read only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pathToFileURL } from 'node:url'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { registerPageHooks } from './render-pages.ts'
import type { Channel } from './matrix.ts'
import type { AnomaliesScreen } from './anomalies-db.ts'
import type { DetectionRow } from './anomalies-db.ts'

registerPageHooks()

const ORG = '00000000-0000-4000-8000-000000000000'
const CH = '11111111-1111-4111-8111-111111111111'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min))
const channel = (id: string, name: string): Channel => ({ id, name, type: 'chat', lag_seconds: 60, idle_bound_seconds: null, capabilities: [] })

const det = (over: Partial<DetectionRow> = {}): DetectionRow => ({
  org_id: ORG, source: 'flink', detection_id: 'det-demo-1', channel_id: CH, detection: 'Patrón demo',
  detected_at: at(5), confidence: 0.875, infra_evidence: { nota: 'evidencia demo' }, business_evidence: null,
  correlation_id: 'corr-demo-1', source_watermark: at(60), reasons: [], ...over,
})

const SCREEN = (over: Partial<AnomaliesScreen> = {}): AnomaliesScreen => ({
  orgId: ORG, present: true, sourceAbsent: false, sourceWatermark: at(60),
  channels: [channel(CH, 'Canal Demo')], selected: [channel(CH, 'Canal Demo')], watermark: at(60),
  window: { from: at(0), to: at(60), channelIds: [CH] },
  detections: [det(), det({ detection_id: 'det-demo-2', channel_id: null, detection: 'Patrón de toda la organización', detected_at: at(20), confidence: null })],
  ...over,
})

const render = async (props: Record<string, unknown>) => {
  const m = await import(pathToFileURL(resolve('app/bob/anomalies/view.tsx')).href)
  return renderToStaticMarkup(createElement(m.AnomaliesView, props))
}

test('admin: the detections with channel, confidence and the engine names', async () => {
  const html = await render({ a: 'technical', read: SCREEN() })
  assert.match(html, /Patrón demo/)
  assert.match(html, /Canal Demo/)
  assert.match(html, /87,5 %|0,875|88 %/)
  assert.match(html, /bob_detections/)
  assert.match(html, /det-demo-1/)
  assert.doesNotMatch(html, /no hay fuente|sin fuente/i)
})

test('an organization-wide detection says so, and a missing confidence is a dash, never 0', async () => {
  const html = await render({ a: 'viewer', read: SCREEN() })
  assert.match(html, /Toda la organización/)
  assert.match(html, /Patrón de toda la organización/)
  assert.match(html, /<td[^>]*>—<\/td>/)
})

test('source absent: the screen says it, and never «no anomalies»', async () => {
  for (const a of ['technical', 'viewer']) {
    const html = await render({ a, read: SCREEN({ sourceAbsent: true, detections: [], sourceWatermark: null }) })
    assert.match(html, /detecciones/i, a)
    assert.match(html, /no se (puede|sabe)|sin confirmar|no hay fuente|no llega/i, a)
    assert.doesNotMatch(html, /no hay anomal|sin anomal|0 anomal|ninguna anomal/i, a)
  }
  const tech = await render({ a: 'technical', read: SCREEN({ sourceAbsent: true, detections: [], sourceWatermark: null }) })
  assert.match(tech, /detections_source_absent/)
})

test('source absent beside some detections: both, with the warning above the list', async () => {
  const html = await render({ a: 'viewer', read: SCREEN({ sourceAbsent: true }) })
  assert.match(html, /Patrón demo/)
  assert.ok(html.indexOf('Patrón demo') > html.search(/no se (puede|sabe)|sin confirmar|no hay fuente|no llega/i))
})

test('live source, nothing detected: «none» is said only now', async () => {
  const html = await render({ a: 'viewer', read: SCREEN({ detections: [] }) })
  assert.match(html, /No se detectó ninguna anomalía/)
})

test('a base without bob_detections says the function is missing, not «none»', async () => {
  const tech = await render({ a: 'technical', read: SCREEN({ present: false, detections: [] }) })
  assert.match(tech, /bob\.bob_detections no existe/)
  const viewer = await render({ a: 'viewer', read: SCREEN({ present: false, detections: [] }) })
  assert.match(viewer, /todavía no está disponible/)
  assert.doesNotMatch(viewer, /No se detectó ninguna/)
})

test('the viewer reads no jargon and no id', async () => {
  const html = await render({ a: 'viewer', read: SCREEN({ sourceAbsent: true }) })
  for (const w of ['bob_detections', 'proj_detections', 'detections_source_absent', 'flink', 'Flink', 'correlation', 'watermark', 'infra_evidence', 'evidencia demo', 'det-demo-1']) {
    assert.doesNotMatch(html, new RegExp(w), w)
  }
  assert.doesNotMatch(html.replace(/ href="[^"]*"/g, ''), UUID)
})

// The shared menu carries the sign-out button; it writes nothing on this screen.
// Only that one button is taken out, so any other control, in the menu or not, still counts.
const WRITE_CONTROLS = /<form|<button|<input|<textarea|<select|\sonclick=|\sonsubmit=|\saction=|\sformaction=/
const withoutSignOut = (html: string) => html.replace(/<button type="button"[^>]*>Cerrar sesión<\/button>/, '')

test('read only: no form, no button, no input, and no write handler under the screen', async () => {
  const html = withoutSignOut(await render({ a: 'technical', read: SCREEN() }))
  assert.doesNotMatch(html, WRITE_CONTROLS)
  const dir = resolve('app/bob/anomalies')
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
  assert.ok(files.length > 0)
  for (const f of files) {
    const src = readFileSync(resolve(dir, f), 'utf8')
    assert.doesNotMatch(src, /export\s+(async\s+)?function\s+(PUT|POST|PATCH|DELETE)\b/, f)
    assert.doesNotMatch(src, /'use server'|"use server"/, f)
  }
})

test('read only: a write control added inside the menu is still caught; only sign-out is exempt', async () => {
  const html = await render({ a: 'technical', read: SCREEN() })
  assert.match(html, /Cerrar sesión/)
  assert.doesNotMatch(withoutSignOut(html), /Cerrar sesión/)
  for (const control of ['<form action="/x"></form>', '<button type="submit">Guardar</button>', '<input name="x"/>', '<a href="/x" onclick="go()">x</a>']) {
    const tampered = html.replace('</nav>', `${control}</nav>`)
    assert.match(withoutSignOut(tampered), WRITE_CONTROLS, control)
  }
})

test('the menu lists Anomalías and marks it as the current screen', async () => {
  for (const a of ['technical', 'viewer']) {
    const html = await render({ a, read: SCREEN() })
    assert.match(html, /<a[^>]*href="\/bob\/anomalies"[^>]*class="[^"]*\bon\b[^"]*"[^>]*>Anomalías<\/a>|<a[^>]*class="[^"]*\bon\b[^"]*"[^>]*href="\/bob\/anomalies"[^>]*>Anomalías<\/a>/, a)
    assert.match(html, /href="\/bob\/performance"/, a)
  }
})

test('every screen menu offers Anomalías after Alertas and before Configuración', () => {
  const parts = readFileSync('app/bob/screen-parts.tsx', 'utf8')
  assert.match(parts, /\['alerts', 'Alertas'\], \['anomalies', 'Anomalías'\], \['actions', 'Acciones'\], \['settings', 'Configuración'\]/)
})
