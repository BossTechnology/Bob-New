// Slice 4 on the web, against the schema `bob` as bob_app (BOb-engine main
// with #73: bob_sentiment_panel, bob_sentiment_rollup and bob.sentiment_config).
// Needs BOB_TEST_DATABASE_URL, like thresholds-db.test.ts; skipped on a base
// without Slice 4, and BOB_REQUIRE_SLICE4=1 (the CI job pinned to a BOb-engine
// with #73) turns that skip into a failure.
//
// Every row a test plants or writes lives inside one transaction that is
// rolled back (rollback-pool.ts). The sentiment rows are written by hand, as
// BOb-engine's own suite does (tests/slice4-sentiment.test.mjs): the reference
// feeder writes no MECA. The figures are invented.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { asBobApp } from './db.ts'
import { hasSentimentPanel, readSentimentScreen, saveSentimentWeight } from './sentiment-db.ts'
import { PANEL_COLUMNS, ROLLUP_COLUMNS, weightRefusal, type PanelRow } from './sentiment.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001' // lag 0, declares orga_conversation, not meca_rum
const T0 = Date.parse('2026-11-25T10:00:00Z')
const BUCKET = 300_000
const at = (i: number) => new Date(T0 + i * BUCKET)
const FROM = at(0).toISOString()
const TO = at(12).toISOString()
// Late enough to seal every bucket of the frame on a channel with a lag.
const WATERMARK = at(40)

// Decided before any test is declared: a `skip` is read when the test is.
const probe = URL ? new pg.Client({ connectionString: URL }) : null
await probe?.connect()
const present = probe ? await hasSentimentPanel(probe as unknown as pg.PoolClient) : false
await probe?.end()

const live = () => (!URL ? 'BOB_TEST_DATABASE_URL not set' : !present ? 'the database has no Slice 4' : false)

// With BOB_REQUIRE_SLICE4=1 a missing database is a failure too, not a skip.
const required = process.env.BOB_REQUIRE_SLICE4 === '1'
test('the database has Slice 4 when CI says it must', { skip: !URL && !required ? 'BOB_TEST_DATABASE_URL not set' : false }, () => {
  if (!required) return
  assert.ok(URL, 'BOB_REQUIRE_SLICE4=1 but BOB_TEST_DATABASE_URL is not set')
  assert.equal(present, true, 'BOB_REQUIRE_SLICE4=1 but the database has no Slice 4')
})

let rb: RollbackPool
before(async () => {
  if (live()) return
  rb = await rollbackPool(URL!)
  // Without telemetry every cell reads «not configured» (Slice 3).
  await rb.owner.query("UPDATE bob.organizations SET telemetry_started_at = '2026-11-01' WHERE id IN ($1, $2)", [A, B])
  for (const t of ['bob.proj_sentiment', 'bob.proj_metric_counts']) {
    await rb.owner.query(`SELECT bob.proj_ensure_partition('${t}'::regclass, '2026-11-01')`)
  }
})
after(async () => { await rb?.end() })
beforeEach(async () => { if (rb) await rb.owner.query('SAVEPOINT test') })
afterEach(async () => { if (rb) await rb.owner.query('ROLLBACK TO SAVEPOINT test') })

// One proj_sentiment row per state named; a state given 0 is a row with a zero.
async function sent(channel: string, source: 'orga' | 'meca', i: number, reading: Record<string, number>, org = A) {
  for (const [s, n] of Object.entries(reading)) {
    await rb.owner.query(`
      INSERT INTO bob.proj_sentiment (org_id, channel_id, source, state, bucket_start,
        reading_count, closing_count, sealed, source_watermark, feeder_version)
      VALUES ($1, $2, $3, $4, $5, $6, 0, true, $7, 'web-test')`,
    [org, channel, source, s, at(i), n, WATERMARK])
  }
}

// The three failure counts, each carrying the customer turns in session_count.
async function fail(channel: string, i: number, f: { abstained: number; classifier_down: number; label_missing: number; turns: number }) {
  for (const metric of ['abstained', 'classifier_down', 'label_missing'] as const) {
    await rb.owner.query(`
      INSERT INTO bob.proj_metric_counts (org_id, channel_id, actor_type, metric_id,
        bucket_start, event_count, session_count, sealed, source_watermark, feeder_version)
      VALUES ($1, $2, 'user', $3, $4, $5, $6, true, $7, 'web-test')`,
    [A, channel, metric, at(i), f[metric], f.turns, WATERMARK])
  }
}

// A clean ORGA bucket: 10 turns, 8 labelled (5 s0, 3 s2), 1 abstained, 1 missing.
const orgaClean = async (i: number) => {
  await sent(WHATSAPP, 'orga', i, { s0: 5, s2: 3 })
  await fail(WHATSAPP, i, { abstained: 1, classifier_down: 0, label_missing: 1, turns: 10 })
}

const declareMeca = () => rb.owner.query(
  "INSERT INTO bob.channel_capabilities (org_id, channel_id, capability) VALUES ($1, $2, 'meca_rum') ON CONFLICT DO NOTHING",
  [A, WHATSAPP])

const screen = (org = A) => readSentimentScreen(org, { from: FROM, to: TO, channel: org === A ? WHATSAPP : undefined }, rb.pool)
const pick = (rows: PanelRow[], source: string, i: number) =>
  rows.find((r) => r.channel_id === WHATSAPP && r.source === source && r.bucket_start.getTime() === at(i).getTime())

const checksum = async () => (await rb.owner.query(
  `SELECT md5(coalesce(string_agg(t::text, ',' ORDER BY t::text), '')) AS h FROM bob.proj_sentiment t WHERE org_id = $1`, [A])).rows[0].h

// ── Reading ──────────────────────────────────────────────────────────────────

test('the panel as bob_app: the five counts are proj_sentiment\'s, the failures beside them, MECA absent (FR-35)', { skip: live() }, async () => {
  await orgaClean(0)
  const s = await screen()
  assert.equal(s.present, true)
  assert.equal(s.weight, null)
  const orga = pick(s.panel, 'orga', 0)!
  assert.equal(orga.state, 'observed')
  assert.deepEqual([orga.counts.s0, orga.counts.s1, orga.counts.s2, orga.counts.s3, orga.counts.s4], [5, 0, 3, 0, 0])
  assert.equal(orga.labelled, 8)
  assert.deepEqual([orga.abstained, orga.classifier_down, orga.label_missing, orga.customer_turns], [1, 0, 1, 10])
  assert.ok(!orga.reasons.includes('accounting_gap'), JSON.stringify(orga.reasons))
  // a sealed bucket with no row is absent, never a zero distribution
  const empty = pick(s.panel, 'orga', 5)!
  assert.notEqual(empty.state, 'observed')
  assert.equal(empty.labelled, null)
  // FR-35: no meca_rum, MECA not configured and never a 0
  const meca = s.panel.filter((r) => r.source === 'meca')
  assert.ok(meca.length > 0)
  for (const r of meca) {
    assert.equal(r.state, 'not_configured')
    assert.deepEqual(r.reasons, ['capability_not_declared:meca_rum'])
    assert.equal(r.labelled, null)
  }
  const rm = s.rollup.find((r) => r.source === 'meca')!
  assert.equal(rm.state, 'not_configured')
  assert.equal(rm.labelled, null)
  // no weight, no blend: no blended row anywhere
  assert.deepEqual([...s.panel, ...s.rollup].filter((r) => r.source === 'blended'), [])
})

test('an accounting gap reaches the screen as the base\'s reason, and the counts stay as written', { skip: live() }, async () => {
  await sent(WHATSAPP, 'orga', 2, { s1: 4 })
  await fail(WHATSAPP, 2, { abstained: 0, classifier_down: 0, label_missing: 0, turns: 9 })
  const r = pick((await screen()).panel, 'orga', 2)!
  assert.equal(r.labelled, 4)
  assert.equal(r.customer_turns, 9)
  assert.ok(r.reasons.includes('accounting_gap'), JSON.stringify(r.reasons))
})

// ── The weight (U1) ──────────────────────────────────────────────────────────

test('a saved weight is read back and applied when the panel runs; no reading is rewritten', { skip: live() }, async () => {
  await declareMeca()
  await orgaClean(0)
  await sent(WHATSAPP, 'meca', 0, { s1: 4, s4: 4 })
  const before = await checksum()

  const saved = await saveSentimentWeight(A, 0.25, rb.pool)
  assert.strictEqual(saved.mechanical_weight, 0.25)
  let s = await screen()
  assert.strictEqual(s.weight, 0.25)
  let b = pick(s.panel, 'blended', 0)!
  assert.equal(b.state, 'observed')
  // computed on shares: ORGA 5/8, 0, 3/8, 0, 0 and MECA 0, 4/8, 0, 0, 4/8
  const expect = (o: number, m: number, w: number) => (1 - w) * o + w * m
  const close = (x: number | null, y: number) => assert.ok(x !== null && Math.abs(x - y) < 1e-9, `${x} != ${y}`)
  close(b.shares.s0, expect(5 / 8, 0, 0.25))
  close(b.shares.s1, expect(0, 0.5, 0.25))
  close(b.shares.s4, expect(0, 0.5, 0.25))

  await saveSentimentWeight(A, 0.5, rb.pool)
  s = await screen()
  b = pick(s.panel, 'blended', 0)!
  close(b.shares.s0, expect(5 / 8, 0, 0.5))
  assert.equal(await checksum(), before, 'changing the weight rewrote proj_sentiment')
})

test('weight 0 is a weight (all ORGA); NULL is no blend at all', { skip: live() }, async () => {
  await declareMeca()
  await orgaClean(0)
  await sent(WHATSAPP, 'meca', 0, { s1: 2 })
  await saveSentimentWeight(A, 0, rb.pool)
  let s = await screen()
  assert.strictEqual(s.weight, 0)
  const b = pick(s.panel, 'blended', 0)!
  assert.ok(b.shares.s0 !== null && Math.abs(b.shares.s0 - 5 / 8) < 1e-9)
  await saveSentimentWeight(A, null, rb.pool)
  s = await screen()
  assert.strictEqual(s.weight, null)
  assert.deepEqual(s.panel.filter((r) => r.source === 'blended'), [])
})

test('a weight out of range is refused by the base, and the screen says so in plain words (422)', { skip: live() }, async () => {
  for (const w of [1.5, -0.1]) {
    let err: unknown
    try { await saveSentimentWeight(A, w, rb.pool) } catch (e) { err = e }
    assert.ok(err, `${w} was accepted`)
    assert.deepEqual(weightRefusal(err), { status: 422, error: 'El peso tiene que estar entre 0 y 1, o en blanco.' }, String(err))
  }
  assert.strictEqual((await screen()).weight, null)
})

// ── Tenancy and privileges (§8, 19 and 20) ───────────────────────────────────

test('tenant B never reads A\'s weight, and B\'s weight is not A\'s', { skip: live() }, async () => {
  await saveSentimentWeight(A, 0.25, rb.pool)
  assert.strictEqual((await screen(B)).weight, null)
  await saveSentimentWeight(B, 0.9, rb.pool)
  assert.strictEqual((await screen(A)).weight, 0.25)
  assert.strictEqual((await screen(B)).weight, 0.9)
  assert.ok((await screen(B)).panel.every((r) => r.channel_id !== WHATSAPP))
})

async function refused(sql: string, params: unknown[] = []): Promise<string | undefined> {
  try {
    await asBobApp(A, (db) => db.query(sql, params), rb.pool, { write: true })
  } catch (e) {
    return (e as { code?: string }).code
  }
  return undefined
}

test('bob_app writes only its own weight: no DELETE, no TRUNCATE, no other organization, no reading', { skip: live() }, async () => {
  await saveSentimentWeight(A, 0.25, rb.pool)
  assert.equal(await refused('DELETE FROM bob.sentiment_config'), '42501')
  assert.equal(await refused('TRUNCATE bob.sentiment_config'), '42501')
  assert.equal(await refused('INSERT INTO bob.sentiment_config (org_id, mechanical_weight) VALUES ($1, 0.5)', [B]), '42501')
  assert.equal(await refused(`UPDATE bob.proj_sentiment SET reading_count = 0`), '42501')
  assert.strictEqual((await screen(B)).weight, null)
})

// ── The reader names every column, and the base has no sixth state (§8, 12) ─

const outColumns = async (signature: string) => (await rb.owner.query(`
  SELECT a.name FROM pg_proc p, unnest(p.proargnames, p.proargmodes) AS a(name, mode)
   WHERE p.oid = $1::regprocedure AND a.mode = 't'`, [signature])).rows.map((r) => r.name as string)

test('the columns of the two functions are the ones the reader names (org_id aside)', { skip: live() }, async () => {
  const panel = await outColumns('bob.bob_sentiment_panel(uuid, uuid[], timestamptz, timestamptz)')
  const rollup = await outColumns('bob.bob_sentiment_rollup(uuid, uuid[], timestamptz, timestamptz)')
  assert.deepEqual(panel.filter((c) => c !== 'org_id').sort(), [...PANEL_COLUMNS].sort())
  assert.deepEqual(rollup.sort(), [...ROLLUP_COLUMNS].sort())
})
