// The queue snapshot (contract §6.9) against the schema `bob` as bob_app:
// bob.bob_queue_state, from BOb-engine 20261201110000_queue_snapshot.sql.
// Needs BOB_TEST_DATABASE_URL; skipped on a base without the function, and
// BOB_REQUIRE_QUEUE=1 (the CI job pinned to an engine with it) turns that skip
// into a failure.
//
// The snapshots are planted by hand inside one transaction that is rolled back
// (rollback-pool.ts): the reference feeder writes none. The figures are invented.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { readPerformance } from './projection-reader.ts'
import { buildQueues } from './queue.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const VOICE_A = 'aaaaaaaa-2222-4000-8000-00000000000a'
const VOICE_B = 'bbbbbbbb-2222-4000-8000-000000000002'
const TO = new Date('2026-11-25T10:30:00Z')
const WINDOW = { from: '2026-11-25T10:00:00Z', to: TO.toISOString(), channel: VOICE_A }
const FN = 'bob.bob_queue_state(uuid, uuid[], timestamptz)'

const probe = URL ? new pg.Client({ connectionString: URL }) : null
await probe?.connect()
const present = probe ? (await probe.query('SELECT to_regprocedure($1) IS NOT NULL AS p', [FN])).rows[0].p === true : false
await probe?.end()

const live = () => (!URL ? 'BOB_TEST_DATABASE_URL not set' : !present ? 'the database has no bob_queue_state' : false)

const required = process.env.BOB_REQUIRE_QUEUE === '1'
test('the database has the queue snapshot when CI says it must', { skip: !URL && !required ? 'BOB_TEST_DATABASE_URL not set' : false }, () => {
  if (!required) return
  assert.ok(URL, 'BOB_REQUIRE_QUEUE=1 but BOB_TEST_DATABASE_URL is not set')
  assert.equal(present, true, 'BOB_REQUIRE_QUEUE=1 but the database has no bob_queue_state')
})

let rb: RollbackPool
const snap = (org: string, channel: string, queue: string, observed: string, f: (number | null)[]) => rb.owner.query(`
  INSERT INTO bob.proj_queue_snapshot
    (org_id, channel_id, queue_ref, bucket_start, observed_at, waiting, agents_logged_in, agents_available,
     agents_on_call, sealed, source_watermark, feeder_version)
  VALUES ($1, $2, $3, to_timestamp(floor(extract(epoch FROM $4::timestamptz) / 300) * 300), $4, $5, $6, $7, $8,
          true, $4, 'test')`, [org, channel, queue, observed, ...f])

before(async () => {
  if (live()) return
  rb = await rollbackPool(URL!)
  await rb.owner.query("SELECT bob.proj_ensure_partition('bob.proj_queue_snapshot'::regclass, '2026-11-01')")
  // ventas: an older snapshot and the latest, 3 min before the window ends.
  await snap(A, VOICE_A, 'ventas', '2026-11-25T10:22:00Z', [9, 9, 9, 9])
  await snap(A, VOICE_A, 'ventas', '2026-11-25T10:27:00Z', [4, 6, 0, 5])
  // soporte: the same agents may be in both queues; its snapshot is stale.
  await snap(A, VOICE_A, 'soporte', '2026-11-25T10:15:00Z', [1, 6, 2, 3])
  // reclamos: a figure the PBX did not send.
  await snap(A, VOICE_A, 'reclamos', '2026-11-25T10:28:00Z', [2, 3, null, 1])
  // Two days old: not returned at all.
  await snap(A, VOICE_A, 'antigua', '2026-11-23T10:28:00Z', [1, 1, 1, 1])
  // Another organization's queue on its own channel.
  await snap(B, VOICE_B, 'ventas', '2026-11-25T10:28:00Z', [8, 8, 8, 8])
})
after(async () => { await rb?.end() })

test('one row per queue, as bob_app, at the window end', { skip: live() }, async () => {
  const read = await readPerformance(A, WINDOW, rb.pool)
  assert.equal(read.queueAt.toISOString(), TO.toISOString())
  const b = buildQueues(read.queues, read.selected, read.queueAt)
  assert.ok(b.present)
  if (!b.present) return
  assert.deepEqual(b.queues.map((q) => q.queue_ref), ['reclamos', 'soporte', 'ventas'])
  const by = Object.fromEntries(b.queues.map((q) => [q.queue_ref, q]))
  assert.equal(by.ventas.state, 'observed')
  assert.deepEqual([by.ventas.waiting, by.ventas.agents_logged_in, by.ventas.agents_available, by.ventas.agents_on_call], [4, 6, 0, 5])
  assert.equal(by.ventas.observed_at?.toISOString(), '2026-11-25T10:27:00.000Z')
  // PR-10: not carried is NULL, never 0.
  assert.equal(by.reclamos.agents_available, null)
  assert.equal(by.reclamos.waiting, 2)
})

test('a snapshot 10 min old or more is not observed, with no figures', { skip: live() }, async () => {
  const read = await readPerformance(A, WINDOW, rb.pool)
  const soporte = read.queues!.find((q) => q.queue_ref === 'soporte')!
  assert.equal(soporte.state, 'not_observed')
  assert.deepEqual(soporte.reasons, ['snapshot_stale'])
  assert.deepEqual([soporte.waiting, soporte.agents_logged_in, soporte.agents_available, soporte.agents_on_call], [null, null, null, null])
})

test('the claim scopes the queues: B sees none of A, A none of B', { skip: live() }, async () => {
  const a = await readPerformance(A, { from: WINDOW.from, to: WINDOW.to }, rb.pool)
  assert.ok(a.queues!.every((q) => q.channel_id.startsWith('aaaaaaaa')))
  const b = await readPerformance(B, { from: WINDOW.from, to: WINDOW.to }, rb.pool)
  assert.deepEqual(b.queues!.map((q) => [q.channel_id, q.queue_ref]), [[VOICE_B, 'ventas']])
})
