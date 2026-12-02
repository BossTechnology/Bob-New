// The queue snapshot (contract §6.9) against the schema `bob` as bob_app:
// bob.bob_queue_state, from BOb-engine 20261201110000_queue_snapshot.sql.
// Needs BOB_TEST_DATABASE_URL; skipped on a base without the function, and
// BOB_REQUIRE_QUEUE=1 (the CI job pinned to an engine with it) turns that skip
// into a failure.
//
// The queue is read now, never at the window's end (review of #87: a stopped
// feeder must not make an old snapshot look fresh). So the snapshots are
// planted relative to the clock, inside one transaction that is rolled back
// (rollback-pool.ts): the reference feeder writes none. The figures are invented.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { asBobApp } from './db.ts'
import { readPerformance } from './projection-reader.ts'
import { buildQueues, readQueueStates } from './queue.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const VOICE_A = 'aaaaaaaa-2222-4000-8000-00000000000a'
const VOICE_B = 'bbbbbbbb-2222-4000-8000-000000000002'
// The fixture's window: its watermark is days old, which is the point.
const WINDOW = { from: '2026-11-18T14:00:00Z', to: '2026-11-18T14:30:00Z', channel: VOICE_A }
const FN = 'bob.bob_queue_state(uuid, uuid[], timestamptz)'
const ago = (min: number) => new Date(Date.now() - min * 60_000)

const probe = URL ? new pg.Client({ connectionString: URL }) : null
await probe?.connect()
const present = probe ? (await probe.query('SELECT to_regprocedure($1) IS NOT NULL AS p', [FN])).rows[0].p === true : false
// The partitions are created here, committed and empty, and not inside the
// rolled-back transaction: creating one there would hold an exclusive lock
// that every other live reader of the table waits on (review of #87).
if (present) {
  for (const d of [ago(0), ago(3 * 24 * 60)]) {
    await probe!.query("SELECT bob.proj_ensure_partition('bob.proj_queue_snapshot'::regclass, date_trunc('month', $1::timestamptz)::date)", [d])
  }
}
await probe?.end()

const live = () => (!URL ? 'BOB_TEST_DATABASE_URL not set' : !present ? 'the database has no bob_queue_state' : false)

const required = process.env.BOB_REQUIRE_QUEUE === '1'
test('the database has the queue snapshot when CI says it must', { skip: !URL && !required ? 'BOB_TEST_DATABASE_URL not set' : false }, () => {
  if (!required) return
  assert.ok(URL, 'BOB_REQUIRE_QUEUE=1 but BOB_TEST_DATABASE_URL is not set')
  assert.equal(present, true, 'BOB_REQUIRE_QUEUE=1 but the database has no bob_queue_state')
})

let rb: RollbackPool
const snap = (org: string, channel: string, queue: string, observed: Date, f: (number | null)[]) => rb.owner.query(`
  INSERT INTO bob.proj_queue_snapshot
    (org_id, channel_id, queue_ref, bucket_start, observed_at, waiting, agents_logged_in, agents_available,
     agents_on_call, sealed, source_watermark, feeder_version)
  VALUES ($1, $2, $3, to_timestamp(floor(extract(epoch FROM $4::timestamptz) / 300) * 300), $4, $5, $6, $7, $8,
          true, $4, 'test')`, [org, channel, queue, observed, ...f])

before(async () => {
  if (live()) return
  rb = await rollbackPool(URL!)
  // ventas: an older snapshot and the latest, 3 min ago.
  await snap(A, VOICE_A, 'ventas', ago(8), [9, 9, 9, 9])
  await snap(A, VOICE_A, 'ventas', ago(3), [4, 6, 0, 5])
  // soporte: the same agents may be in both queues; its snapshot is 15 min old.
  await snap(A, VOICE_A, 'soporte', ago(15), [1, 6, 2, 3])
  // reclamos: a figure the PBX did not send.
  await snap(A, VOICE_A, 'reclamos', ago(2), [2, 3, null, 1])
  // Two days old: not returned at all.
  await snap(A, VOICE_A, 'antigua', ago(2 * 24 * 60), [1, 1, 1, 1])
  // Another organization's queue on its own channel.
  await snap(B, VOICE_B, 'ventas', ago(2), [8, 8, 8, 8])
})
after(async () => { await rb?.end() })

test('one row per queue, as bob_app, read now whatever the window', { skip: live() }, async () => {
  const before = Date.now()
  const read = await readPerformance(A, WINDOW, rb.pool)
  // The window ends in November; the queue is asked for now.
  assert.ok(read.queueAt.getTime() >= before)
  const b = buildQueues(read.queues, read.selected, read.queueAt)
  assert.equal(b.present, true)
  if (b.present !== true) return
  assert.deepEqual(b.queues.map((q) => q.queue_ref), ['reclamos', 'soporte', 'ventas'])
  const by = Object.fromEntries(b.queues.map((q) => [q.queue_ref, q]))
  assert.equal(by.ventas.state, 'observed')
  assert.deepEqual([by.ventas.waiting, by.ventas.agents_logged_in, by.ventas.agents_available, by.ventas.agents_on_call], [4, 6, 0, 5])
  // PR-10: not carried is NULL, never 0.
  assert.equal(by.reclamos.agents_available, null)
  assert.equal(by.reclamos.waiting, 2)
})

test('a snapshot 10 min old or more is not observed, with no figures', { skip: live() }, async () => {
  const read = await readPerformance(A, WINDOW, rb.pool)
  assert.ok(Array.isArray(read.queues))
  const soporte = read.queues.find((q) => q.queue_ref === 'soporte')!
  assert.equal(soporte.state, 'not_observed')
  assert.deepEqual(soporte.reasons, ['snapshot_stale'])
  assert.deepEqual([soporte.waiting, soporte.agents_logged_in, soporte.agents_available, soporte.agents_on_call], [null, null, null, null])
})

test('RLS, not the filter: B\'s claim asking for A\'s queues gets none', { skip: live() }, async () => {
  // p_org = A and A's channel pass the function's WHERE; only RLS hides them.
  const rows = await asBobApp(B, (db) => readQueueStates(db, A, [VOICE_A], new Date()), rb.pool)
  assert.deepEqual(rows, [])
  const own = await asBobApp(A, (db) => readQueueStates(db, A, [VOICE_A, VOICE_B], new Date()), rb.pool)
  assert.ok(Array.isArray(own) && own.length === 3 && own.every((q) => q.channel_id === VOICE_A))
})
