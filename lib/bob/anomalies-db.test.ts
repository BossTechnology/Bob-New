// The anomalies read against the schema `bob` as bob_app (BOb-engine with
// #108: bob.bob_detections). Needs BOB_TEST_DATABASE_URL; skipped on a base
// without the function, and BOB_REQUIRE_SLICE8=1 (a CI job pinned to a
// BOb-engine with #108) turns that skip into a failure. Rows are planted as
// the stack's owner inside a transaction that is rolled back; the figures are
// invented.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { hasDetections, readAnomaliesScreen } from './anomalies-db.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001'
const T0 = Date.parse('2026-12-01T10:00:00Z')
const at = (i: number) => new Date(T0 + i * 300_000)
const FROM = at(0).toISOString()
const TO = at(12).toISOString()

const probe = URL ? new pg.Client({ connectionString: URL }) : null
await probe?.connect()
const present = probe ? await hasDetections(probe as unknown as pg.PoolClient) : false
await probe?.end()

const live = () => (!URL ? 'BOB_TEST_DATABASE_URL not set' : !present ? 'the database has no bob_detections (BOb-engine #108)' : false)

const required = process.env.BOB_REQUIRE_SLICE8 === '1'
test('the database has bob_detections when CI says it must', { skip: !URL && !required ? 'BOB_TEST_DATABASE_URL not set' : false }, () => {
  if (!required) return
  assert.ok(URL, 'BOB_REQUIRE_SLICE8=1 but BOB_TEST_DATABASE_URL is not set')
  assert.equal(present, true, 'BOB_REQUIRE_SLICE8=1 but the database has no bob_detections')
})

let rb: RollbackPool
before(async () => { if (!live()) rb = await rollbackPool(URL!) })
after(async () => { await rb?.end() })
beforeEach(async () => { if (rb) await rb.owner.query('SAVEPOINT test') })
afterEach(async () => { if (rb) await rb.owner.query('ROLLBACK TO SAVEPOINT test') })

async function plant(org: string, id: string, channel: string | null, i: number, watermark: Date) {
  await rb.owner.query(`SELECT bob.proj_ensure_partition('bob.proj_detections'::regclass, '2026-12-01')`)
  await rb.plant(`
    INSERT INTO bob.proj_detections (org_id, detection_id, channel_id, detection, detected_at, confidence, source_watermark, correlation_id, feeder_version)
    VALUES ($1, $2, $3, 'Patrón demo', $4, 0.9, $5, 'corr-demo', 'demo')`, [org, id, channel, at(i), watermark])
}
const screen = (org = A) => readAnomaliesScreen(org, { from: FROM, to: TO }, rb.pool)

test('no detection at all: the source is absent, not «none»', { skip: live() }, async () => {
  const s = await screen()
  assert.equal(s.present, true)
  assert.equal(s.sourceAbsent, true)
  assert.deepEqual(s.detections, [])
})

test('a detection whose watermark reaches the end of the frame: live source, one detection', { skip: live() }, async () => {
  await plant(A, 'det-demo-1', WHATSAPP, 3, at(12))
  const s = await screen()
  assert.equal(s.sourceAbsent, false)
  assert.equal(s.detections.length, 1)
  assert.equal(s.detections[0].detection_id, 'det-demo-1')
})

test('a watermark short of the frame\'s end: absent, with the detection still listed', { skip: live() }, async () => {
  await plant(A, 'det-demo-1', WHATSAPP, 3, at(6))
  const s = await screen()
  assert.equal(s.sourceAbsent, true)
  assert.equal(s.detections.length, 1)
})

test('an organization-wide detection (channel null) is returned under a channel filter', { skip: live() }, async () => {
  await plant(A, 'det-demo-wide', null, 2, at(12))
  const s = await readAnomaliesScreen(A, { from: FROM, to: TO, channel: WHATSAPP }, rb.pool)
  assert.equal(s.detections.length, 1)
  assert.equal(s.detections[0].channel_id, null)
})

test('another organization\'s detections never show (RLS)', { skip: live() }, async () => {
  await plant(B, 'det-demo-b', null, 2, at(12))
  const s = await screen()
  assert.equal(s.detections.length, 0)
  assert.equal(s.sourceAbsent, true)
})

test('the reader writes nothing: proj_detections is unchanged after a read', { skip: live() }, async () => {
  await plant(A, 'det-demo-1', WHATSAPP, 3, at(12))
  const sum = async () => (await rb.owner.query('SELECT count(*)::int AS n FROM bob.proj_detections')).rows[0].n
  const before = await sum()
  await screen()
  assert.equal(await sum(), before)
})
