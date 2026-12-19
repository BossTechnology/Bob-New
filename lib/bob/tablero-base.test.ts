// BOB-50: the dashboard at `/` is the box's only screen (Henry, 2026-12-17):
// no switch, no /bob/* screens, the role on `/`, the way back after signing in,
// and the menu.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { needsRole } from './box-proxy.ts'
import { safeNext } from './portal-handover.ts'
import { HOME_PATH } from './runtime.ts'
import { boxAccess } from './surface.ts'
import { registerPageHooks } from './render-pages.ts'

registerPageHooks()

test('no switch: the box does not read BOB_TABLERO, and the old screens are gone', () => {
  assert.doesNotMatch(readFileSync('deploy/caja/compose.yml', 'utf8'), /BOB_TABLERO/)
  for (const f of ['lib/bob/runtime.ts', 'app/page.tsx']) assert.doesNotMatch(readFileSync(f, 'utf8'), /BOB_TABLERO/, f)
  assert.equal(existsSync('app/bob'), false, 'app/bob is gone')
  for (const p of ['/bob', '/bob/', '/bob/performance', '/bob/thresholds', '/bob/alerts/x', '/bob/bobee', '/dashboard.html', '/bob-live.mjs']) {
    assert.equal(boxAccess(p), 'off', p)
  }
})

// Discovered, not listed: no file of the app links to a /bob/* page.
test('nothing in the app links to a /bob/* page', () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []))
  for (const f of walk('app')) assert.doesNotMatch(readFileSync(f, 'utf8'), /['"`]\/bob(\/|['"`])/, f)
})

test('`/` needs a role, like the screens', () => {
  assert.equal(needsRole('/'), true)
  assert.equal(needsRole('/auth/me'), false)
})

test('after signing in: back to `/`; a saved link to an old screen lands there too', () => {
  assert.equal(HOME_PATH, '/')
  assert.equal(safeNext(null), '/')
  assert.equal(safeNext('/login'), '/')
  for (const old of ['/bob', '/bob/', '/bob/alerts', '/bob/performance?channel=x']) assert.equal(safeNext(old), '/', old)
  assert.equal(safeNext('/?centro=alertas'), '/?centro=alertas')
  assert.equal(safeNext('/bobee'), '/bobee', 'only the /bob/ path, not a prefix of words')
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

test('outside the box `/` sends to the simulator', async () => {
  const saved = { ...process.env }
  try {
    delete process.env.BOB_CAJA
    await assert.rejects(home(), /NEXT_REDIRECT \/dashboard\.html/)
  } finally { process.env = saved }
})

test('in the box `/` renders the bar, whatever BOB_TABLERO says', async () => {
  const saved = { ...process.env }
  try {
    Object.assign(process.env, { BOB_CAJA: '1', BOB_TABLERO: '0' })
    g.__bobGate = 'forbidden'
    const element = await home() as unknown as { type: (p: unknown) => Promise<never>; props: unknown }
    assert.match(renderToStaticMarkup(await element.type(element.props)), /no tiene acceso/)
    const { Barra } = await import(new URL('../../app/_tablero/barra.tsx', import.meta.url).href)
    const html = renderToStaticMarkup(createElement(Barra, {}))
    for (const centro of ['anomalias', 'alertas', 'alarmas', 'acciones']) assert.ok(html.includes(`href="/?centro=${centro}"`), centro)
    for (const name of ['Menú', 'Anomalías', 'Alertas', 'Alarmas', 'Acciones', 'Cerrar sesión']) assert.ok(html.includes(name), name)
    assert.doesNotMatch(html, /href="\/bob/)
  } finally { process.env = saved }
})

test('the menu: Umbrales, AutoComm, AutoBotz, Identidad, idioma y canales, and Cerrar sesión; BObee is off', async () => {
  const { Barra } = await import(new URL('../../app/_tablero/barra.tsx', import.meta.url).href)
  const html = renderToStaticMarkup(createElement(Barra, { consulta: 'periodo=hoy' }))
  const menu = /<nav[^>]*aria-label="Configuración general"[\s\S]*?<\/nav>/.exec(html)![0]
  const items = [...menu.matchAll(/<li><a[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a><\/li>/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(items, [
    ['/?periodo=hoy&amp;ajustes=umbrales', 'Umbrales'],
    ['/?periodo=hoy&amp;ajustes=autocomm', 'AutoComm · quién se entera'],
    ['/?periodo=hoy&amp;ajustes=autobotz', 'AutoBotz · qué se hace'],
    ['/?periodo=hoy&amp;ajustes=cuenta', 'Identidad, idioma y canales'],
  ])
  assert.match(menu, /Cerrar sesión/)
  // Not the demo's generic «BOb Configuration» (Business Context, logo, Apply Config).
  assert.doesNotMatch(menu, /BOb Configuration|Business Context|Apply Config/)
  // BObee's button says it is off and opens nothing.
  assert.match(html, /<span[^>]*title="BObee todavía no está en el tablero"[^>]*aria-disabled="true"/)
  assert.doesNotMatch(html, /<a[^>]*href="[^"]*bobee/)
})
