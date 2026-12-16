// Slice 5 on the web, against the schema `bob` as bob_app (BOb-engine with
// Slice 5 and its review fixes, d235954). Needs BOB_TEST_DATABASE_URL, like
// projection-reader.test.ts. Every row a test plants or writes lives inside one
// transaction that is rolled back (rollback-pool.ts), so the files that run
// in parallel never see it.
//
// What each test pins: the screens read what the base decides (bob_threshold_status,
// bob_effective_durations), write what the base accepts and show what it refuses.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import {
  readThresholds, readThresholdsScreen, readThresholdStatus, saveResponseLevel, saveThreshold,
} from './thresholds-db.ts'
import { dbRefusal, subjectStatuses } from './thresholds.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001'
const FROM = new Date('2026-11-18T14:00:00Z')
const TO = new Date('2026-11-18T14:30:00Z')

let rb: RollbackPool
before(async () => {
  if (!URL) return
  rb = await rollbackPool(URL)
  // Without telemetry every cell reads «not configured» (Slice 3).
  await rb.owner.query("UPDATE bob.organizations SET telemetry_started_at = '2026-11-01' WHERE id = $1", [A])
})
after(async () => { await rb?.end() })
// Each test starts from the same world: what it plants goes with a savepoint.
beforeEach(async () => { if (rb) await rb.owner.query('SAVEPOINT test') })
afterEach(async () => { if (rb) await rb.owner.query('ROLLBACK TO SAVEPOINT test') })

const plantThreshold = async (cols: Record<string, unknown>) => {
  const keys = Object.keys(cols)
  const { rows } = await rb.owner.query(
    `INSERT INTO bob.threshold_configs (org_id, ${keys.join(', ')})
     VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`, [A, ...keys.map((k) => cols[k])])
  return rows[0].id as string
}

// ── Reading ──────────────────────────────────────────────────────────────────

test('a threshold shows its effective durations: explicit ones as set, NULL as the system default', { skip }, async () => {
  const explicit = await plantThreshold({ metric_id: 'resolved', upper_bound: 5, cooldown_seconds: 900 })
  const inherited = await plantThreshold({ metric_id: 'abandoned', upper_bound: 5 })
  const r = await readThresholds(A, rb.pool)
  const e = r.thresholds.find((t) => t.id === explicit)!
  const i = r.thresholds.find((t) => t.id === inherited)!
  assert.deepEqual([e.cooldown_seconds, e.effective.cooldown_seconds], [900, 900])
  assert.deepEqual([i.cooldown_seconds, i.effective.cooldown_seconds], [null, 1800])
  assert.equal(i.effective.escalation_after_seconds, 7200)
  assert.equal(i.effective.recovery_dwell_seconds, 300)
  assert.deepEqual(r.defaults, { cooldown_seconds: 1800, escalation_after_seconds: 7200, recovery_dwell_seconds: 300 })
  // numeric bounds come back as numbers, not strings
  assert.strictEqual(e.upper_bound, 5)
})

test('a threshold whose metric is not in the catalog is flagged: nothing will evaluate it', { skip }, async () => {
  // The simulator saves under its own keys («res», «aba»); the base joins on the catalog's.
  const id = await plantThreshold({ metric_id: 'res', upper_bound: 5 })
  const r = await readThresholds(A, rb.pool)
  assert.equal(r.thresholds.find((t) => t.id === id)!.in_catalog, false)
  assert.ok(r.metrics.includes('resolved'))
  assert.ok(!r.metrics.includes('res'))
})

test('tenant B reads none of A\'s thresholds', { skip }, async () => {
  const mine = await plantThreshold({ metric_id: 'resolved', upper_bound: 5 })
  assert.ok((await readThresholds(A, rb.pool)).thresholds.some((t) => t.id === mine))
  // B has thresholds of its own in the fixture; none is A's
  const seen = await readThresholds(B, rb.pool)
  assert.ok(!seen.thresholds.some((t) => t.id === mine))
  const { rows } = await rb.owner.query('SELECT id FROM bob.threshold_configs WHERE org_id = $1', [A])
  const ours = new Set(rows.map((r) => r.id))
  assert.ok(seen.thresholds.every((t) => !ours.has(t.id)))
})

test('a breaching threshold with no response paints breach; an absent bucket is not evaluated and ends nothing', { skip }, async () => {
  const id = await plantThreshold({ metric_id: 'resolved', lower_bound: 2 })
  const rows = await readThresholdStatus(A, { from: FROM, to: TO, channelIds: [WHATSAPP] }, rb.pool)
  const human = subjectStatuses(rows).find((s) => s.threshold_id === id && s.actor_type === 'human')!
  assert.equal(human.lastEvaluated?.status, 'breach')
  assert.equal(human.lastEvaluated?.severity, 'critical')
  // the last bucket of the window has no row: not evaluated, with the base's reason
  assert.equal(human.latest.status, 'not_evaluated')
  assert.ok(human.latest.reasons.includes('not_observed'))
  // and that bucket is not read as a value
  assert.equal(human.latest.value, null)
  const { rows: responses } = await rb.owner.query('SELECT count(*)::int AS n FROM bob.response_rules WHERE threshold_id = $1', [id])
  assert.equal(responses[0].n, 0, 'the threshold has no response at all')
})

test('proximity is 20 % and 10 % inside the bound, on screen only: it writes no alert', { skip }, async () => {
  const w = { from: FROM, to: TO, channelIds: [WHATSAPP] }
  const alerts = async () => (await rb.owner.query('SELECT count(*)::int AS n FROM bob.alert_log WHERE org_id = $1', [A])).rows[0].n
  const before = await alerts()
  // human: 1 at 14:05. 1.1 puts it within 10 % of the bound, 1.2 within 20 %.
  const near10 = await plantThreshold({ metric_id: 'resolved', upper_bound: 1.1, scope_kind: 'actor', scope_ref: 'human' })
  const near20 = await plantThreshold({ metric_id: 'resolved', upper_bound: 1.2, scope_kind: 'actor', scope_ref: 'asa' })
  const rows = await readThresholdStatus(A, w, rb.pool)
  const at = (id: string, actor: string, iso: string) => rows.find((r) => r.threshold_id === id && r.actor_type === actor && r.bucket_start.toISOString() === iso)!
  assert.deepEqual([at(near10, 'human', '2026-11-18T14:05:00.000Z').status, at(near10, 'human', '2026-11-18T14:05:00.000Z').proximity_pct], ['near', 10])
  // asa has no resolved rows with value 1 here: 0 is not within 20 % of 1.2, so it is inside the bound
  assert.equal(at(near20, 'asa', '2026-11-18T14:05:00.000Z').status, 'ok')
  assert.equal(await alerts(), before)
})

test('the screen reads thresholds, channels and status in one window: the last hour by default', { skip }, async () => {
  await plantThreshold({ metric_id: 'resolved', lower_bound: 2 })
  // no window asked: it ends at the watermark's bucket and spans twelve buckets
  const s = await readThresholdsScreen(A, {}, rb.pool)
  assert.equal(s.window.to.getTime() - s.window.from.getTime(), 12 * 300_000)
  assert.equal(s.channels.length, 3)
  assert.deepEqual(s.window.channelIds.sort(), s.channels.map((c) => c.id).sort())
  assert.ok(s.thresholds.length >= 1)
  const one = await readThresholdsScreen(A, { channel: WHATSAPP, from: FROM.toISOString(), to: TO.toISOString() }, rb.pool)
  assert.deepEqual(one.window.channelIds, [WHATSAPP])
  assert.ok(one.status.some((r) => r.status === 'breach'))
  await assert.rejects(readThresholdsScreen(A, { channel: '99999999-9999-4999-8999-999999999999' }, rb.pool), /99999999/)
})

// ── Writing: the base's limits, shown as the base said them ─────────────────

const refusalOf = async (p: Promise<unknown>) => {
  try { await p } catch (e) { return { refusal: dbRefusal(e), error: e as Error & { code?: string } } }
  return null
}
const patch = (over: Record<string, unknown> = {}) => ({
  upper_bound: 10, lower_bound: null, peak_mode: 'off', peak_windows: [],
  cooldown_seconds: null, escalation_after_seconds: null, recovery_dwell_seconds: null, ...over,
})

test('a threshold saves, and saving again is an update of the same one (F-48)', { skip }, async () => {
  const a = await saveThreshold(A, 'resolved', patch({ cooldown_seconds: 600 }) as never, rb.pool)
  const b = await saveThreshold(A, 'resolved', patch({ upper_bound: 12, cooldown_seconds: null }) as never, rb.pool)
  assert.equal(b.id, a.id)
  assert.strictEqual(b.upper_bound, 12)
  assert.equal(b.cooldown_seconds, null)
})

test('cooldown and escalation under 300 s are refused by the base, and the screen says what it said', { skip }, async () => {
  for (const col of ['cooldown_seconds', 'escalation_after_seconds', 'recovery_dwell_seconds']) {
    const r = await refusalOf(saveThreshold(A, 'resolved', patch({ [col]: 299 }) as never, rb.pool))
    assert.ok(r, `${col}: 299 was accepted`)
    assert.equal(r.refusal?.status, 422)
    assert.match(r.refusal!.error, new RegExp(`threshold_configs_.*(floor)`), col)
    // 300 is accepted
    await saveThreshold(A, 'resolved', patch({ [col]: 300 }) as never, rb.pool)
  }
})

test('a peak window that is not {start, end} in HH:MM is refused by the base (F-54)', { skip }, async () => {
  const bad = await refusalOf(saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', peak_windows: [{ start: '9am', end: '25:99' }] }) as never, rb.pool))
  assert.equal(bad?.refusal?.status, 422)
  assert.match(bad!.refusal!.error, /peak_windows_shape/)
  // the old simulator shape is refused too
  const old = await refusalOf(saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', peak_windows: [{ from: '09:00', to: '11:00' }] }) as never, rb.pool))
  assert.equal(old?.refusal?.status, 422)
  const ok = await saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', peak_windows: [{ start: '09:00', end: '11:00' }] }) as never, rb.pool)
  assert.deepEqual(ok.peak_windows, [{ start: '09:00', end: '11:00' }])
})

test('days and time zone round-trip, and the base refuses a zone or a day it does not know (3.5)', { skip }, async () => {
  const windows = [{ start: '09:00', end: '11:00', days: [1, 2, 3, 4, 5] }]
  await saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', peak_windows: windows, peak_timezone: 'America/Bogota' }) as never, rb.pool)
  // A save that carries no zone keeps the stored one.
  await saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', peak_windows: windows }) as never, rb.pool)
  const r = await readThresholds(A, rb.pool)
  const t = r.thresholds.find((x) => x.metric_id === 'resolved')!
  assert.equal(r.zonas, true)
  assert.equal(t.peak_timezone, 'America/Bogota')
  assert.deepEqual(t.peak_windows, windows)
  for (const bad of [{ peak_timezone: 'Marte/Olimpo' }, { peak_windows: [{ start: '09:00', end: '11:00', days: [8] }] }]) {
    assert.equal((await refusalOf(saveThreshold(A, 'resolved', patch({ peak_mode: 'manual', ...bad }) as never, rb.pool)))?.refusal?.status, 422)
  }
})

test('a trigger_level inside the bounds is refused, and so are bounds that would cross it (F-59)', { skip }, async () => {
  const id = (await saveThreshold(A, 'resolved', patch({ upper_bound: 10 }) as never, rb.pool)).id
  const { rows } = await rb.owner.query(
    "INSERT INTO bob.response_rules (org_id, threshold_id, type, name) VALUES ($1, $2, 'alert', 'r') RETURNING id", [A, id])
  const rid = rows[0].id as string
  const inside = await refusalOf(saveResponseLevel(A, rid, { trigger_level: 5, sustained_for_seconds: null }, rb.pool))
  assert.equal(inside?.refusal?.status, 422)
  assert.match(inside!.refusal!.error, /trigger_level 5 is inside the bounds/)
  const ok = await saveResponseLevel(A, rid, { trigger_level: 15, sustained_for_seconds: 600 }, rb.pool)
  assert.strictEqual(ok.trigger_level, 15)
  assert.equal(ok.sustained_for_seconds, 600)
  const crossing = await refusalOf(saveThreshold(A, 'resolved', patch({ upper_bound: 20 }) as never, rb.pool))
  assert.equal(crossing?.refusal?.status, 422)
  assert.match(crossing!.refusal!.error, /trigger_level/)
  const sustained = await refusalOf(saveResponseLevel(A, rid, { trigger_level: 15, sustained_for_seconds: 299 }, rb.pool))
  assert.match(sustained!.refusal!.error, /sustained_floor/)
})

test('a response of another organization is not found, never written', { skip }, async () => {
  const id = (await saveThreshold(A, 'resolved', patch() as never, rb.pool)).id
  const { rows } = await rb.owner.query(
    "INSERT INTO bob.response_rules (org_id, threshold_id, type, name) VALUES ($1, $2, 'alert', 'r') RETURNING id", [A, id])
  await assert.rejects(saveResponseLevel(B, rows[0].id, { trigger_level: 15, sustained_for_seconds: null }, rb.pool), /not found/i)
})
