// BOB-50 1.1: the switch, the role on `/`, the way back after signing in, and
// the page at `/`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { needsRole } from './box-proxy.ts'
import { safeNext } from './portal-handover.ts'
import { homePath, tableroOn } from './runtime.ts'
import { boxAccess } from './surface.ts'
import { registerPageHooks } from './render-pages.ts'

registerPageHooks()

test('the new dashboard is off unless a box switches it on', () => {
  assert.equal(tableroOn({}), false)
  assert.equal(tableroOn({ BOB_TABLERO: '1' }), false, 'never outside the box')
  assert.equal(tableroOn({ BOB_CAJA: '1' }), false)
  assert.equal(tableroOn({ BOB_CAJA: '1', BOB_TABLERO: '0' }), false)
  assert.equal(tableroOn({ BOB_CAJA: '1', BOB_TABLERO: '1' }), true)
  assert.match(readFileSync('deploy/caja/compose.yml', 'utf8'), /BOB_TABLERO: "\$\{BOB_TABLERO:-0\}"/)
})

test('`/` needs a role, like the screens', () => {
  assert.equal(needsRole('/'), true)
  assert.equal(needsRole('/auth/me'), false)
})

test('after signing in: back to `/` with the switch on, unchanged with it off', () => {
  assert.equal(homePath({ BOB_CAJA: '1' }), '/bob/performance')
  assert.equal(homePath({ BOB_CAJA: '1', BOB_TABLERO: '1' }), '/')
  assert.equal(safeNext(null, '/'), '/')
  assert.equal(safeNext('/login', '/'), '/')
  assert.equal(safeNext('/bob/alerts', '/'), '/bob/alerts')
  assert.equal(safeNext(null), '/bob/performance')
})

test('the dashboard icons are served to a session, and every one the code names exists', () => {
  assert.equal(boxAccess('/tablero/alertas.png'), 'session')
  for (const name of ['bobee', 'anomalias', 'alertas', 'alarmas', 'acciones']) {
    assert.ok(existsSync(`public/tablero/${name}.png`), name)
  }
})

type Page = (p: { searchParams: Promise<Record<string, string>> }) => Promise<{ type: unknown; props: { search: unknown } }>
const g = globalThis as { __bobGate?: unknown }

async function home() {
  const page = (await import(new URL('../../app/page.tsx', import.meta.url).href)).default as Page
  return page({ searchParams: Promise.resolve({}) })
}

test('`/` sends to the current page while the switch is off', async () => {
  const saved = { ...process.env }
  try {
    process.env.BOB_CAJA = '1'
    delete process.env.BOB_TABLERO
    await assert.rejects(home(), /NEXT_REDIRECT \/dashboard\.html/)
  } finally { process.env = saved }
})

test('with the switch on, `/` renders the bar and keeps the place of what has no data', async () => {
  const saved = { ...process.env }
  try {
    Object.assign(process.env, { BOB_CAJA: '1', BOB_TABLERO: '1' })
    g.__bobGate = 'forbidden'
    const element = await home() as unknown as { type: (p: unknown) => Promise<never>; props: unknown }
    assert.match(renderToStaticMarkup(await element.type(element.props)), /no tiene acceso/)
    const { Barra } = await import(new URL('../../app/_tablero/barra.tsx', import.meta.url).href)
    const html = renderToStaticMarkup(createElement(Barra, { bobee: false }))
    for (const centro of ['anomalias', 'alertas', 'alarmas', 'acciones']) assert.ok(html.includes(`href="/?centro=${centro}"`), centro)
    for (const name of ['Menú', 'Anomalías', 'Alertas', 'Alarmas', 'Acciones', 'Cerrar sesión']) assert.ok(html.includes(name), name)
    assert.doesNotMatch(html, /href="\/bob\/bobee"/)
  } finally { process.env = saved }
})
