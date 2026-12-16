// The alert list and detail, as bob_app against schema bob (BOb-engine with
// Slice 5). Alerts are written by the evaluator alone (F-53), so the test
// plants them as the stack's owner inside a transaction that is rolled back
// (rollback-pool.ts) and reads them the way the screen does.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { readAlertDetail, readAlerts } from './alerts-db.ts'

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

type Plant = { type: string; bucket: string; severity?: string; escalates?: string; subject?: string; org?: string }
let thresholdId: string
let responseId: string
// One alert row, as the evaluator writes it.
async function plantAlert(p: Plant): Promise<string> {
  const { rows } = await rb.plant(`
    INSERT INTO bob.alert_log (org_id, metric_id, metric_name, alert_type, value, threshold, severity,
      threshold_id, response_id, subject_key, channel_id, actor_type, bucket_start, escalates_alert_id)
    VALUES ($1, 'resolved', 'Resolved', $2, 0, 2, $3, $4, $5, $6, $7, 'human', $8, $9) RETURNING id`,
  [p.org ?? A, p.type, p.severity ?? 'warning', thresholdId, responseId,
    p.subject ?? `${thresholdId}:${WHATSAPP}:human`, WHATSAPP, p.bucket, p.escalates ?? null])
  return rows[0].id
}

async function world() {
  const t = await rb.owner.query(
    `INSERT INTO bob.threshold_configs (org_id, metric_id, lower_bound, escalation_after_seconds) VALUES ($1, 'resolved', 2, 600) RETURNING id`, [A])
  thresholdId = t.rows[0].id
  const r = await rb.owner.query(
    `INSERT INTO bob.response_rules (org_id, threshold_id, type, name) VALUES ($1, $2, 'alert', 'r') RETURNING id`, [A, thresholdId])
  responseId = r.rows[0].id
  const fired = await plantAlert({ type: 'lower', bucket: '2026-11-18T14:00:00Z' })
  const escalation = await plantAlert({ type: 'escalation', bucket: '2026-11-18T14:05:00Z', severity: 'critical', escalates: fired })
  const recovery = await plantAlert({ type: 'recovery', bucket: '2026-11-18T14:20:00Z' })
  const refused = await plantAlert({ type: 'lower', bucket: '2026-11-18T14:30:00Z', subject: `${thresholdId}:${WHATSAPP}:asa` })
  await rb.plant(`
    INSERT INTO bob.outbound_queue (org_id, response_rule_id, autobotz_id, alert_log_id, idempotency_key, state, suppressed_reason, mutative)
    VALUES ($1, $2, $3, $4, 'k1', 'suppressed', 'rate_limit_per_hour', true)`, [A, responseId, AUTOBOTZ, refused])
  return { fired, escalation, recovery, refused }
}

test('the list shows fired, escalated, recovered and suppressed, newest bucket first', { skip }, async () => {
  const w = await world()
  const list = await readAlerts(A, {}, rb.pool)
  // other rows may exist in the base; these four are the ones this test planted
  const ours = new Set(Object.values(w))
  const alerts = list.alerts.filter((a) => ours.has(a.id))
  assert.deepEqual(alerts.map((a) => a.id), [w.refused, w.recovery, w.escalation, w.fired])
  assert.deepEqual(alerts.map((a) => a.kind), ['suppressed', 'recovered', 'escalated', 'fired'])
  assert.deepEqual(alerts[0].suppressed, ['rate_limit_per_hour'])
  assert.equal(alerts[0].channel_name, 'WhatsApp')
  assert.equal(alerts[3].bucket_start?.toISOString(), '2026-11-18T14:00:00.000Z')
  assert.strictEqual(alerts[3].threshold, 2)
})

test('each kind filters the list on its own', { skip }, async () => {
  const w = await world()
  const ours = new Set(Object.values(w))
  const ids = async (kind: 'fired' | 'escalated' | 'recovered' | 'suppressed') =>
    (await readAlerts(A, { kind }, rb.pool)).alerts.map((a) => a.id).filter((id) => ours.has(id))
  assert.deepEqual(await ids('fired'), [w.fired])
  assert.deepEqual(await ids('escalated'), [w.escalation])
  assert.deepEqual(await ids('recovered'), [w.recovery])
  assert.deepEqual(await ids('suppressed'), [w.refused])
})

test('the list says when it was cut', { skip }, async () => {
  await world()
  const list = await readAlerts(A, { limit: 2 }, rb.pool)
  assert.equal(list.alerts.length, 2)
  assert.equal(list.truncated, true)
})

test('the detail carries the subject\'s timeline, its intentions and the threshold\'s durations', { skip }, async () => {
  const w = await world()
  const d = (await readAlertDetail(A, w.escalation, rb.pool))!
  assert.equal(d.alert.kind, 'escalated')
  // linked to the alert it raises, once per breach (RS-04)
  assert.equal(d.escalates?.id, w.fired)
  // the subject's alerts in bucket order: the other subject's is not in it
  assert.deepEqual(d.timeline.map((a) => a.id), [w.fired, w.escalation, w.recovery])
  // the escalation duration this threshold set, and the defaults it inherits
  assert.deepEqual(d.effective, { cooldown_seconds: 1800, escalation_after_seconds: 600, recovery_dwell_seconds: 300 })
  const refused = (await readAlertDetail(A, w.refused, rb.pool))!
  assert.deepEqual(refused.intentions.map((i) => [i.state, i.suppressed_reason]), [['suppressed', 'rate_limit_per_hour']])
})

test('the subject\'s state carries the bucket clock when the evaluator has written one', { skip }, async () => {
  const w = await world()
  await rb.plant(`
    INSERT INTO bob.evaluation_state (org_id, subject_key, response_id, threshold_id, channel_id, actor_type,
      breached_since, last_fired_at, last_alert_id, last_bucket_evaluated)
    VALUES ($1, $2, $3, $4, $5, 'human', '2026-11-18T14:00:00Z', '2026-11-18T14:05:00Z', $6, '2026-11-18T14:10:00Z')`,
  [A, `${thresholdId}:${WHATSAPP}:human`, responseId, thresholdId, WHATSAPP, w.fired])
  const d = (await readAlertDetail(A, w.fired, rb.pool))!
  assert.equal(d.state?.breached_since?.toISOString(), '2026-11-18T14:00:00.000Z')
  assert.equal(d.state?.last_fired_at?.toISOString(), '2026-11-18T14:05:00.000Z')
  assert.equal(d.state?.last_bucket_evaluated?.toISOString(), '2026-11-18T14:10:00.000Z')
})

test('another organization\'s alerts are neither listed nor opened', { skip }, async () => {
  const w = await world()
  assert.deepEqual((await readAlerts(B, {}, rb.pool)).alerts.filter((a) => a.id === w.fired), [])
  assert.equal(await readAlertDetail(B, w.fired, rb.pool), null)
})

test('an id that is not a uuid is not found, not an error', { skip }, async () => {
  assert.equal(await readAlertDetail(A, 'nope', rb.pool), null)
})
