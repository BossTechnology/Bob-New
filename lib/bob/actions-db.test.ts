// The actions read against schema bob as bob_app (the box's engine, 7195f91).
// Needs BOB_TEST_DATABASE_URL. Rows are planted as the stack's owner inside a
// transaction that is rolled back; every value is invented.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { readActions } from './actions-db.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001'
const AUTOBOTZ = 'aaaaaaaa-3333-4000-8000-0000000000a1'

let rb: RollbackPool
before(async () => { if (URL) rb = await rollbackPool(URL) })
after(async () => { await rb?.end() })
beforeEach(async () => { if (rb) await rb.owner.query('SAVEPOINT test') })
afterEach(async () => { if (rb) await rb.owner.query('ROLLBACK TO SAVEPOINT test') })

async function plant(key: string): Promise<string> {
  const t = await rb.owner.query(
    `INSERT INTO bob.threshold_configs (org_id, metric_id, lower_bound, escalation_after_seconds) VALUES ($1, 'resolved', 2, 600) RETURNING id`, [A])
  const r = await rb.owner.query(
    `INSERT INTO bob.response_rules (org_id, threshold_id, type, name) VALUES ($1, $2, 'alert', 'r') RETURNING id`, [A, t.rows[0].id])
  const al = await rb.plant(`
    INSERT INTO bob.alert_log (org_id, metric_id, metric_name, alert_type, value, threshold, severity,
      threshold_id, response_id, subject_key, channel_id, actor_type, bucket_start)
    VALUES ($1, 'resolved', 'Resolved', 'lower', 0, 2, 'warning', $2, $3, $4, $5, 'human', '2026-11-18T14:00:00Z') RETURNING id`,
  [A, t.rows[0].id, r.rows[0].id, `${t.rows[0].id}:${WHATSAPP}:human:${key}`, WHATSAPP])
  await rb.plant(`
    INSERT INTO bob.outbound_queue (org_id, response_rule_id, autobotz_id, alert_log_id, idempotency_key, state, suppressed_reason, mutative)
    VALUES ($1, $2, $3, $4, $5, 'suppressed', 'rate_limit_per_hour', true)`, [A, r.rows[0].id, AUTOBOTZ, al.rows[0].id, key])
  return al.rows[0].id
}

test('the queue of the org, with its alert, and nothing of another org', { skip }, async () => {
  const alert = await plant('k1')
  const mine = await readActions(A, {}, rb.pool)
  assert.equal(mine.actions.length, 1)
  assert.equal(mine.actions[0].alert_log_id, alert)
  assert.equal(mine.actions[0].state, 'suppressed')
  assert.equal(mine.truncated, false)
  const other = await readActions(B, {}, rb.pool)
  assert.deepEqual(other.actions, [])
})

test('bob_app has no write on the queue: the read is a read only transaction', { skip }, async () => {
  await plant('k2')
  const { actions } = await readActions(A, { limit: 1 }, rb.pool)
  assert.equal(actions.length, 1)
  assert.ok(!('body' in actions[0]) && !('mutative' in actions[0]))
})
