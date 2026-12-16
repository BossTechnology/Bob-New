// The Slice 5 screens, rendered as they ship (app/bob/thresholds/view.tsx,
// app/bob/alerts/view.tsx), as admin and as a viewer. The views take what the
// readers return, so the figures here are the ones the base decided; what is
// pinned is how they are painted and who may edit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { registerPageHooks } from './render-pages.ts'
import type { Channel } from './matrix.ts'
import type { StatusRow } from './thresholds.ts'
import type { AlertDetail, AlertItem } from './alerts-db.ts'
import type { ThresholdsScreen } from './thresholds-db.ts'
import type { EvaluationCycle } from './evaluation-cycle.ts'

registerPageHooks()

const ORG = '00000000-0000-4000-8000-000000000000'
const CH = '11111111-1111-4111-8111-111111111111'
const T1 = '22222222-2222-4222-8222-222222222222'
const T2 = '33333333-3333-4333-8333-333333333333'
const R1 = '44444444-4444-4444-8444-444444444444'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const view = (path: string) => import(pathToFileURL(resolve(path)).href)

const channel: Channel = { id: CH, name: 'Canal Demo', type: 'whatsapp', lag_seconds: 0, idle_bound_seconds: null, capabilities: [] }
const at = (min: number) => new Date(Date.UTC(2026, 10, 18, 14, min))
const status = (over: Partial<StatusRow>): StatusRow => ({
  threshold_id: T1, subject_key: `${T1}:${CH}:human`, channel_id: CH, metric: 'resolved', actor_type: 'human',
  bucket_start: at(0), status: 'ok', side: null, bound: 2, value: 3, severity: null, proximity_pct: null,
  sealed: true, in_peak_window: false, reasons: [], ...over,
})

const NOW = new Date(Date.UTC(2026, 10, 18, 14, 40))
const EVALUATED: EvaluationCycle = { last: new Date(Date.UTC(2026, 10, 18, 14, 25)), now: NOW }
const NEVER: EvaluationCycle = { last: null, now: NOW }

const SCREEN: ThresholdsScreen = {
  cycle: EVALUATED,
  channels: [channel], selected: [channel], watermark: at(30),
  window: { from: at(0), to: at(30), channelIds: [CH] },
  metrics: ['resolved', 'abandoned'],
  defaults: { cooldown_seconds: 1800, escalation_after_seconds: 7200, recovery_dwell_seconds: 300 },
  thresholds: [
    {
      id: T1, metric_id: 'resolved', scope_kind: 'company', scope_ref: null, upper_bound: null, lower_bound: 2,
      peak_mode: 'manual', peak_windows: [{ start: '09:00', end: '11:00' }],
      cooldown_seconds: 900, escalation_after_seconds: null, recovery_dwell_seconds: null,
      effective: { cooldown_seconds: 900, escalation_after_seconds: 7200, recovery_dwell_seconds: 300 }, in_catalog: true,
    },
    {
      id: T2, metric_id: 'res', scope_kind: 'company', scope_ref: null, upper_bound: 5, lower_bound: null,
      peak_mode: 'off', peak_windows: [], cooldown_seconds: null, escalation_after_seconds: null, recovery_dwell_seconds: null,
      effective: { cooldown_seconds: 1800, escalation_after_seconds: 7200, recovery_dwell_seconds: 300 }, in_catalog: false,
    },
  ],
  responses: [{ id: R1, threshold_id: T1, type: 'alert', name: 'Aviso', trigger_level: 1, sustained_for_seconds: 600 }],
  status: [
    status({ bucket_start: at(0), status: 'ok' }),
    status({ bucket_start: at(5), status: 'breach', severity: 'critical', side: 'lower', value: 0 }),
    // the newest bucket has no row: absent, not a recovery
    status({ bucket_start: at(10), status: 'not_evaluated', value: null, bound: null, reasons: ['not_observed', 'no_liveness'] }),
    status({ subject_key: `${T1}:${CH}:asa`, actor_type: 'asa', status: 'near', proximity_pct: 10, side: 'upper', value: 1.9, bound: 2 }),
  ],
}

const render = async (path: string, name: string, props: Record<string, unknown>) => {
  const m = await view(path)
  return renderToStaticMarkup(createElement(m[name], props))
}
const withoutHrefs = (html: string) => html.replace(/ href="[^"]*"/g, '')
// The screens' own navigation carries the sign-out button; what a screen edits is below it.
const body = (html: string) => html.replace(/<nav class="channels">[\s\S]*?<\/nav>/, '')

// ── Thresholds ───────────────────────────────────────────────────────────────

test('thresholds as admin: limits, inherited and set durations, status of each subject, editors', async () => {
  const html = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a: 'technical', canEdit: true, read: SCREEN })
  assert.match(html, /Enfriamiento 15 min/)
  assert.match(html, /Enfriamiento 15 min<\/span>/, 'an explicit cooldown is not marked as inherited')
  assert.match(html, /Escalamiento 2 h<span[^>]*> \(hereda del sistema\)/)
  assert.match(html, /Recuperación 5 min<span[^>]*> \(hereda del sistema\)/)
  assert.match(html, /manual · 09:00–11:00 UTC/)
  // a breach with no response painted from the status alone; the absent newest bucket does not end it
  assert.match(html, /Incumplido · crítico/)
  assert.match(html, /Último bucket: No evaluado/)
  // proximity, on screen only
  assert.match(html, /Cerca del límite \(≤10 %\)/)
  assert.match(html, /no genera alerta/)
  // editors for the one that can be saved, and for the level of its response
  assert.match(html, /Guardar umbral/)
  assert.match(html, /Guardar nivel/)
  assert.match(html, /Nuevo umbral/)
  // a threshold on a metric the catalog does not have is flagged, and not editable
  assert.match(html, /«res» no está en el catálogo/)
  assert.equal(html.match(/Guardar umbral/g)?.length, 1)
  // the base's limits are said to be the base's
  assert.match(html, /los valida la base/)
})

test('thresholds as a viewer: the same figures, no editor, no jargon', async () => {
  const html = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a: 'viewer', canEdit: false, read: SCREEN })
  assert.doesNotMatch(body(html), /<form|<button|<input|<select/, 'a viewer edits nothing')
  assert.match(html, /Incumplido · crítico/)
  assert.match(html, /Cerca del límite \(≤10 %\)/)
  const seen = withoutHrefs(html)
  for (const [name, re] of [
    ['un uuid', UUID], ['subject', /subject/i], ['bob_threshold_status', /bob_threshold_status/], ['not_observed', /not_observed/],
    ['no_liveness', /no_liveness/], ['catálogo', /catálogo/], ['hereda del sistema', /hereda del sistema/], ['base', /\bbase\b/i],
    ['Slice', /slice/i], ['la métrica res', /«res»/], ['un instante ISO', /\d{4}-\d\d-\d\dT\d\d:/], ['org', new RegExp(ORG)],
  ] as [string, RegExp][]) assert.doesNotMatch(seen, re, `${name} visible to a viewer`)
  assert.match(html, /Este umbral no se evalúa/)
})

test('a threshold with no response says it paints but writes no alert', async () => {
  const html = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a: 'technical', canEdit: false, read: SCREEN })
  assert.match(html, /Sin respuestas: el umbral se pinta, pero no escribe alertas/)
})

// ── Alerts ───────────────────────────────────────────────────────────────────

const item = (over: Partial<AlertItem>): AlertItem => ({
  id: '55555555-5555-4555-8555-555555555555', alert_type: 'lower', kind: 'fired', severity: 'warning', metric_id: 'resolved',
  metric_name: 'Resolved', value: 0, threshold: 2, channel_id: CH, channel_name: 'Canal Demo', actor_type: 'human',
  bucket_start: at(0), created_at: at(40), subject_key: `${T1}:${CH}:human`, threshold_id: T1, escalates_alert_id: null,
  suppressed: [], ...over,
})
const A1 = item({ id: 'aaaaaaaa-5555-4555-8555-555555555551' })
const A2 = item({ id: 'aaaaaaaa-5555-4555-8555-555555555552', alert_type: 'escalation', kind: 'escalated', severity: 'critical', bucket_start: at(5), escalates_alert_id: A1.id })
const A3 = item({ id: 'aaaaaaaa-5555-4555-8555-555555555553', alert_type: 'recovery', kind: 'recovered', severity: null, bucket_start: at(20) })
const A4 = item({ id: 'aaaaaaaa-5555-4555-8555-555555555554', kind: 'suppressed', bucket_start: at(30), suppressed: ['rate_limit_per_hour'] })

test('the alert list shows the four kinds, the bucket and links to each detail', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertsListView', { a: 'technical', alerts: [A4, A3, A2, A1], truncated: false, cycle: EVALUATED })
  for (const k of ['Disparada', 'Escalada', 'Recuperada', 'Suprimida']) assert.match(html, new RegExp(`>${k}<`), k)
  assert.match(html, /2026-11-18 14:00Z → 2026-11-18 14:05Z/)
  for (const al of [A1, A2, A3, A4]) assert.ok(html.includes(`href="/bob/alerts/${al.id}"`), al.id)
  for (const k of ['fired', 'escalated', 'recovered', 'suppressed']) assert.ok(html.includes(`href="/bob/alerts?kind=${k}"`), k)
  assert.doesNotMatch(body(html), /<form|<button|<input/, 'the list writes nothing')
})

test('the alert list for a viewer has the figures and no codes or identifiers', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertsListView', { a: 'viewer', alerts: [A4, A1], truncated: true, cycle: EVALUATED })
  const seen = withoutHrefs(html)
  for (const re of [UUID, /subject/i, /alert_log/, /\d{4}-\d\d-\d\dT\d\d:/, /Z →/]) assert.doesNotMatch(seen, re, String(re))
  assert.match(html, /Resueltos/)
  assert.match(html, /hay más/)
})

const DETAIL = (al: AlertItem, over: Partial<AlertDetail> = {}): AlertDetail => ({
  alert: al, escalates: null, timeline: [A1, A2, A3], intentions: [],
  effective: { cooldown_seconds: 1800, escalation_after_seconds: 600, recovery_dwell_seconds: 300 },
  state: null, ...over,
})

test('the detail counts the cooldown on the bucket clock: from the end of the bucket that fired', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertDetailView', { a: 'technical', d: DETAIL(A1) })
  // fired in the bucket 14:00-14:05; 1800 s from its end: the bucket ending 14:35
  assert.match(html, /desde el bucket que termina <span>2026-11-18 14:35Z<\/span>/)
  assert.match(html, /Reloj de bucket/)
  assert.match(html, /Historia del sujeto/)
  // "esta alerta" marks the one open; the others link
  assert.match(html, /<strong>esta alerta<\/strong>/)
})

test('an escalation names the alert it raises, and an intention the limits refused says why', async () => {
  const esc = await render('app/bob/alerts/view.tsx', 'AlertDetailView', { a: 'technical', d: DETAIL(A2, { escalates: A1 }) })
  assert.match(esc, /Escala la alerta/)
  assert.ok(esc.includes(`href="/bob/alerts/${A1.id}"`))
  const sup = await render('app/bob/alerts/view.tsx', 'AlertDetailView', {
    a: 'technical', d: DETAIL(A4, { intentions: [{ id: 'i1', state: 'suppressed', suppressed_reason: 'rate_limit_per_hour', response_rule_id: R1, created_at: at(31) }] }),
  })
  assert.match(sup, /Superó el límite de intenciones por hora/)
})

test('the detail is read only, and the viewer\'s carries no identifier or code', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertDetailView', {
    a: 'viewer', d: DETAIL(A4, { intentions: [{ id: 'i1', state: 'suppressed', suppressed_reason: 'rate_limit_per_hour', response_rule_id: R1, created_at: at(31) }],
      state: { breached_since: at(0), last_fired_at: at(5), escalated_alert_id: null, inside_since: null, last_bucket_evaluated: at(30) } }),
  })
  assert.doesNotMatch(body(html), /<form|<button|<input|<select/)
  const seen = withoutHrefs(html)
  for (const re of [UUID, /subject/i, /alert_log/, /rate_limit_per_hour/, /\d{4}-\d\d-\d\dT\d\d:/, /Escrita/, /Último bucket evaluado/]) {
    assert.doesNotMatch(seen, re, String(re))
  }
  assert.match(html, /Superó el límite de intenciones por hora/)
})

// Absent is not zero: with no timer nobody evaluates and both screens are empty.
test('alerts: the last cycle is stated, and a list with alerts carries no warning', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertsListView', { a: 'viewer', alerts: [A1], truncated: false, cycle: EVALUATED })
  assert.match(html, /Último ciclo de evaluación: hace 15 min/)
  assert.doesNotMatch(html, /Nadie ha evaluado/)
})

test('alerts: never evaluated says nunca and does not claim there are no alerts', async () => {
  for (const a of ['technical', 'viewer']) {
    const html = await render('app/bob/alerts/view.tsx', 'AlertsListView', { a, alerts: [], truncated: false, cycle: NEVER })
    assert.match(html, /Último ciclo de evaluación: nunca/, a)
    assert.match(html, /no significa que todo esté en orden/, a)
    assert.doesNotMatch(html, /No hay alertas/, a)
  }
})

test('alerts: evaluated and empty still says there are none', async () => {
  const html = await render('app/bob/alerts/view.tsx', 'AlertsListView', { a: 'viewer', alerts: [], truncated: false, cycle: EVALUATED })
  assert.match(html, /No hay alertas/)
  assert.match(html, /hace 15 min/)
})

test('thresholds: the last cycle is stated; never says nunca and that the statuses are not a verdict', async () => {
  const ok = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a: 'viewer', canEdit: false, read: SCREEN })
  assert.match(ok, /Último ciclo de evaluación: hace 15 min/)
  assert.doesNotMatch(ok, /Nadie ha evaluado/)
  for (const a of ['technical', 'viewer']) {
    const never = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a, canEdit: false, read: { ...SCREEN, cycle: NEVER } })
    assert.match(never, /Último ciclo de evaluación: nunca/, a)
    assert.match(never, /no significa que todo esté en orden/, a)
  }
})

// BOB-50 3.5: days and time zone, only where the base can hold them.
const conVentana = (over: Partial<ThresholdsScreen>, days?: number[], peak_timezone?: string): ThresholdsScreen => ({
  ...SCREEN, ...over,
  thresholds: [{ ...SCREEN.thresholds[0], peak_windows: [{ start: '09:00', end: '11:00', ...(days ? { days } : {}) }], peak_timezone }],
})

const tarjeta = (read: ThresholdsScreen, dias: boolean) =>
  render('app/bob/thresholds/view.tsx', 'ThresholdCard', { t: read.thresholds[0], a: 'technical', canEdit: true, read, dias })

test('a base without days or zones offers neither, and says UTC', async () => {
  const html = await tarjeta(conVentana({}), true)
  assert.match(html, /manual · 09:00–11:00 UTC/)
  assert.doesNotMatch(html, /Zona horaria|type="checkbox"/)
})

test('the dashboard shows the days and the zone, and edits both', async () => {
  const html = await tarjeta(conVentana({ zonas: true }, [1, 2, 3, 4, 5], 'America/Bogota'), true)
  assert.match(html, /manual · 09:00–11:00 \(Lun a Vie\) America\/Bogota/)
  assert.match(html, /Zona horaria/)
  assert.match(html, /America\/Bogota<\/option>/)
  assert.equal(html.match(/type="checkbox"/g)?.length, 7)
  assert.equal(html.match(/type="checkbox"[^>]*checked=""/g)?.length, 5)
})

test('/bob/thresholds is frozen: even on a base with zones it keeps UTC windows and no days', async () => {
  const html = await render('app/bob/thresholds/view.tsx', 'ThresholdsView', { a: 'technical', canEdit: true, read: conVentana({ zonas: true }, [1, 2], 'America/Bogota') })
  assert.match(html, /manual · 09:00–11:00 UTC/)
  assert.doesNotMatch(html, /Zona horaria|type="checkbox"/)
})
