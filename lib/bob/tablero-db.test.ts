// BOB-50: the dashboard's read against BOb-engine's two-tenant fixture, as
// bob_app. It reads only. Skips without BOB_TEST_DATABASE_URL, like the other
// readers' tests.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { interactionsView } from './tablero.ts'
import { asBobApp } from './db.ts'
import { createRegla, readBots, readContactos, readReglas, setReglaActiva } from './tablero-ajustes-db.ts'
import { readCola } from './tablero-cola.ts'
import { readContadores } from './tablero-contadores.ts'
import { readDetalleMetrica, readQuien, readTablero } from './tablero-db.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const TENANT_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const TENANT_B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WINDOW = { from: '2026-11-18T14:00:00Z', to: '2026-11-18T14:30:00Z' }
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'
const pool = URL ? new pg.Pool({ connectionString: URL, max: 2 }) : null
after(() => pool?.end())

test('the dashboard reads its own organization and nothing of another', { skip }, async () => {
  const a = await readTablero(TENANT_A, WINDOW, pool!)
  const b = await readTablero(TENANT_B, WINDOW, pool!)
  assert.ok(a.channels.length > 0)
  const mine = new Set(a.channels.map((c) => c.id))
  assert.ok(b.channels.every((c) => !mine.has(c.id)))
  assert.ok(a.durations.every((d) => mine.has(d.channel_id)))
  const v = interactionsView(a, 'viewer')
  assert.equal(v.channels.length, a.channels.length)
  assert.ok(v.channels.every((c) => c.checked))
})

test('the header counts read as bob_app; each is a figure or absent', { skip }, async () => {
  const c = await readContadores(TENANT_A, pool!)
  for (const x of [c.anomalias, c.alertas, c.alarmas, c.acciones]) assert.ok(x === null || (Number.isInteger(x.n) && x.n >= 0))
  assert.ok(c.alertas, 'alerts are readable')
})

test('a metric detail reads its own organization and nothing of another', { skip }, async () => {
  const a = await readTablero(TENANT_A, WINDOW, pool!)
  const own = await readDetalleMetrica(TENANT_A, 'resolved', a.window, pool!)
  const foreign = await readDetalleMetrica(TENANT_B, 'resolved', a.window, pool!)
  assert.ok(own.porCanal.length > 0)
  assert.deepEqual(foreign, { porCanal: [], recientes: [] })
})

test('who is behind a count reads its own organization and nothing of another', { skip }, async () => {
  const a = await readTablero(TENANT_A, WINDOW, pool!)
  const own = await readQuien(TENANT_A, 'resolved', 'asa', a.window, pool!)
  const foreign = await readQuien(TENANT_B, 'resolved', 'asa', a.window, pool!)
  const mine = new Set(own.read.actors.map((x) => x.id))
  assert.ok(mine.size > 0)
  assert.equal(foreign.read.actors.filter((x) => mine.has(x.id)).length, 0)
})

test('the queue of each kind reads as bob_app', { skip }, async () => {
  for (const tipo of ['alert', 'alarm', 'action'] as const) {
    const r = await readCola(TENANT_A, tipo, pool!)
    assert.ok(Array.isArray(r.items) && !r.truncated, tipo)
  }
})

test('contacts read as bob_app, of one organization', { skip }, async () => {
  const foreign = new Set((await readContactos(TENANT_B, pool!)).map((c) => c.id))
  for (const c of await readContactos(TENANT_A, pool!)) assert.ok(!foreign.has(c.id))
})

test('AutoBotz read as bob_app, of one organization', { skip }, async () => {
  const foreign = new Set((await readBots(TENANT_B, pool!)).map((b) => b.id))
  for (const b of await readBots(TENANT_A, pool!)) assert.ok(!foreign.has(b.id))
})

test('an anomaly rule is created complete and on, and only its organization turns it off', { skip }, async () => {
  const id = await createRegla(TENANT_A, { metric_id: 'abandoned', name: 'Prueba', deviation: 3, direction: 'up', seasonality: 'none', baseline_days: 7 }, pool!)
  try {
    const mine = (await readReglas(TENANT_A, pool!)).anomalias.find((r) => r.id === id)
    assert.ok(mine?.enabled && mine.completa)
    assert.ok(!(await readReglas(TENANT_B, pool!)).anomalias.some((r) => r.id === id))
    assert.equal(await setReglaActiva(TENANT_B, id, false, pool!), false)
    assert.equal(await setReglaActiva(TENANT_A, id, false, pool!), true)
  } finally {
    await asBobApp(TENANT_A, (db) => db.query('DELETE FROM bob.anomaly_rules WHERE id = $1', [id]), pool!, { write: true })
  }
})
