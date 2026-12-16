// BOB-50: the dashboard's read against BOb-engine's two-tenant fixture, as
// bob_app. It reads only. Skips without BOB_TEST_DATABASE_URL, like the other
// readers' tests.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { interactionsView } from './tablero.ts'
import { asBobApp } from './db.ts'
import { rollbackPool } from './rollback-pool.ts'
import {
  createRegla, createReglaContenido, createRespuesta, deleteRegla, deleteReglaContenido, deleteRespuesta, deleteUmbral,
  readBots, readContactos, readReglas, setReglaActiva,
} from './tablero-ajustes-db.ts'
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

test('rules and responses are created and deleted as bob_app, and only inside the organization', { skip }, async () => {
  const rb = await rollbackPool(URL!)
  try {
    const rule = await createRegla(TENANT_A, { metric_id: 'abandoned', name: 'Prueba P3', deviation: 3, direction: 'up', seasonality: 'none', baseline_days: 7 }, rb.pool)
    const text = await createReglaContenido(TENANT_A, { metric_id: 'temas', name: 'Prueba P3', condition: 'keyword', value: 'queja' }, rb.pool)
    const contact = (await readContactos(TENANT_A, rb.pool))[0]?.id
    const resp = await createRespuesta(TENANT_A, { parent: 'anomaly_rule_id', parent_id: rule, type: 'alert', name: 'R', channel_ids: contact ? [contact] : [], subject: 's', message: 'm', autobotz_id: null }, rb.pool)
    try {
      assert.ok(resp)
      const read = await readReglas(TENANT_A, rb.pool)
      assert.ok(read.contenido.some((r) => r.id === text))
      assert.ok(read.respuestas.some((r) => r.id === resp && r.anomaly_rule_id === rule))
      // Another organization sees none of it, deletes none of it, and cannot hang a response from it.
      const foreign = await readReglas(TENANT_B, rb.pool)
      assert.ok(!foreign.respuestas.some((r) => r.id === resp) && !foreign.contenido.some((r) => r.id === text))
      assert.equal(await createRespuesta(TENANT_B, { parent: 'text_rule_id', parent_id: text, type: 'alert', name: 'x', channel_ids: [], subject: '', message: '', autobotz_id: null }, rb.pool), null)
      assert.equal(await deleteRespuesta(TENANT_B, resp!, rb.pool), false)
      assert.equal(await deleteReglaContenido(TENANT_B, text, rb.pool), false)
      assert.equal(await deleteRegla(TENANT_B, rule, rb.pool), false)
      // A contact of another organization is refused.
      const other = (await readContactos(TENANT_B, rb.pool))[0]?.id
      if (other) assert.equal(await createRespuesta(TENANT_A, { parent: 'text_rule_id', parent_id: text, type: 'alert', name: 'x', channel_ids: [other], subject: '', message: '', autobotz_id: null }, rb.pool), null)
      // An action with no AutoBotz is the base's refusal, not ours.
      await assert.rejects(asBobApp(TENANT_A, (db) => db.query("INSERT INTO bob.response_rules (org_id, text_rule_id, type) VALUES ($1, $2, 'action')", [TENANT_A, text]), rb.pool, { write: true }))
      assert.equal(await deleteRespuesta(TENANT_A, resp!, rb.pool), true)
      assert.equal(await deleteRespuesta(TENANT_A, resp!, rb.pool), false)
    } finally {
      await deleteRegla(TENANT_A, rule, rb.pool)
      await deleteReglaContenido(TENANT_A, text, rb.pool)
    }
    const gone = await readReglas(TENANT_A, rb.pool)
    assert.ok(!gone.anomalias.some((r) => r.id === rule) && !gone.contenido.some((r) => r.id === text))
  } finally { await rb.end() }
})

test('deleting a threshold takes its responses with it and touches no other organization', { skip }, async () => {
  const rb = await rollbackPool(URL!)
  try {
    const metric = 'hallucinations'
    await asBobApp(TENANT_A, (db) => db.query(
      "INSERT INTO bob.threshold_configs (org_id, metric_id, upper_bound) VALUES ($1, $2, 5) ON CONFLICT DO NOTHING", [TENANT_A, metric]), rb.pool, { write: true })
    const th = (await asBobApp(TENANT_A, (db) => db.query('SELECT id FROM bob.threshold_configs WHERE metric_id = $1 AND scope_kind = \'company\'', [metric]), rb.pool)).rows[0].id as string
    const resp = await createRespuesta(TENANT_A, { parent: 'threshold_id', parent_id: th, type: 'alarm', name: 'R', channel_ids: [], subject: '', message: '', autobotz_id: null }, rb.pool)
    assert.ok(resp)
    assert.equal(await deleteUmbral(TENANT_B, metric, rb.pool), false)
    assert.equal(await deleteUmbral(TENANT_A, metric, rb.pool), true)
    const left = await asBobApp(TENANT_A, (db) => db.query('SELECT 1 FROM bob.response_rules WHERE id = $1', [resp]), rb.pool)
    assert.equal(left.rows.length, 0)
  } finally { await rb.end() }
})
