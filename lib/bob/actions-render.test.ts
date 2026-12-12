// The actions screen, rendered as it ships (app/bob/actions/view.tsx): the
// outbox, read only. What is pinned: each row names its origin alert (a link to
// it), the kind of the intention and its state, and the date; an empty queue
// says so without saying all is in order; the intention's body is never
// painted; the screen is read only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pathToFileURL } from 'node:url'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { registerPageHooks } from './render-pages.ts'
import type { ActionItem } from './actions-db.ts'

registerPageHooks()

const ALERT = '22222222-2222-4222-8222-222222222222'
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min))

const item = (over: Partial<ActionItem> = {}): ActionItem => ({
  id: '33333333-3333-4333-8333-333333333333', alert_log_id: ALERT, state: 'queued',
  alert_type: 'lower', metric_id: 'resolved', metric_name: 'Resolved', channel_name: 'Canal Demo',
  created_at: at(5), drained_at: null, ...over,
})

const render = async (props: Record<string, unknown>) => {
  const m = await import(pathToFileURL(resolve('app/bob/actions/view.tsx')).href)
  return renderToStaticMarkup(createElement(m.ActionsView, props))
}

test('each row links to its alert and shows the alert, the state and the date', async () => {
  const html = await render({
    a: 'viewer', truncated: false,
    actions: [item(), item({ id: 'x2', state: 'awaiting_approval' }), item({ id: 'x3', state: 'drained', drained_at: at(9) })],
  })
  assert.match(html, new RegExp(`href="/bob/alerts/${ALERT}"`))
  assert.match(html, /Canal Demo/)
  assert.match(html, /Pendiente/)
  assert.match(html, /Espera aprobación/)
  assert.match(html, /Drenada/)
  assert.match(html, /<ScreenDate|2026|dic/i)
})

test('admin sees the engine states and ids; the viewer reads neither', async () => {
  const props = { truncated: false, actions: [item({ state: 'awaiting_approval' })] }
  const tech = await render({ a: 'technical', ...props })
  assert.match(tech, /awaiting_approval/)
  assert.match(tech, /outbound_queue/)
  const viewer = await render({ a: 'viewer', ...props })
  for (const w of ['awaiting_approval', 'outbound_queue', 'alert_log', '33333333-3333']) assert.doesNotMatch(viewer, new RegExp(w), w)
})

test('an empty queue says so in plain words and never claims all is in order', async () => {
  for (const a of ['technical', 'viewer']) {
    const html = await render({ a, truncated: false, actions: [] })
    assert.match(html, /Sin acciones en cola/, a)
    assert.doesNotMatch(html, /todo en orden|todo está bien|sin problemas|<table/i, a)
  }
})

test('the body of the intention and the suppression reason are never read or painted', async () => {
  const html = await render({ a: 'technical', truncated: false, actions: [item({ ...({ body: 'cuerpo demo', payload: 'dato demo' } as object) })] })
  assert.doesNotMatch(html, /cuerpo demo|dato demo/)
  const db = readFileSync('lib/bob/actions-db.ts', 'utf8')
  assert.doesNotMatch(db, /\bmutative\b|\bpayload\b|\bbody\b/)
})

test('a truncated list says there are more', async () => {
  assert.match(await render({ a: 'viewer', truncated: true, actions: [item()] }), /más recientes/)
})

const WRITE_CONTROLS = /<form|<button|<input|<textarea|<select|\sonclick=|\sonsubmit=|\saction=|\sformaction=/
const withoutSignOut = (html: string) => html.replace(/<button type="button"[^>]*>Cerrar sesión<\/button>/, '')

test('read only: no form, no button, no input, and no write handler under the screen', async () => {
  const html = withoutSignOut(await render({ a: 'technical', truncated: false, actions: [item()] }))
  assert.doesNotMatch(html, WRITE_CONTROLS)
  const dir = resolve('app/bob/actions')
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
  assert.ok(files.length > 0)
  for (const f of files) {
    const src = readFileSync(resolve(dir, f), 'utf8')
    assert.doesNotMatch(src, /export\s+(async\s+)?function\s+(PUT|POST|PATCH|DELETE)\b/, f)
    assert.doesNotMatch(src, /'use server'|"use server"/, f)
  }
})

test('read only: a write control added inside the menu is still caught; only sign-out is exempt', async () => {
  const html = await render({ a: 'technical', truncated: false, actions: [item()] })
  assert.match(html, /Cerrar sesión/)
  for (const control of ['<form action="/x"></form>', '<button type="submit">Aprobar</button>', '<input name="x"/>', '<a href="/x" onclick="go()">x</a>']) {
    assert.match(withoutSignOut(html.replace('</nav>', `${control}</nav>`)), WRITE_CONTROLS, control)
  }
})

test('the menu lists Acciones and marks it as the current screen', async () => {
  const html = await render({ a: 'viewer', truncated: false, actions: [] })
  assert.match(html, /<a[^>]*href="\/bob\/actions"[^>]*class="[^"]*\bon\b[^"]*"[^>]*>Acciones<\/a>|<a[^>]*class="[^"]*\bon\b[^"]*"[^>]*href="\/bob\/actions"[^>]*>Acciones<\/a>/)
  assert.match(readFileSync('app/bob/screen-parts.tsx', 'utf8'), /\['anomalies', 'Anomalías'\], \['actions', 'Acciones'\], \['settings', 'Configuración'\]/)
})
