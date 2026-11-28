// Slice 7 against a BOb-engine local stack, as bob_app under a claim.
//
// Needs BOB_TEST_DATABASE_URL pointing at a stack where BOb-engine's two-tenant
// fixture, the roster and the feeder's world are loaded (scripts/ci/load-bob-world.mjs).
// Skipped otherwise. BOB_REQUIRE_SLICE7=1 (CI, pinned to a BOb-engine with
// Slice 7) turns "the database has no Slice 7" from a skip into a failure.
//
// The world each test needs (an actor, its shift, the channel's figure, its
// seal and its computed_at) is written inside a transaction that rolls back,
// the way BOb-engine's own suite does. The reads under test run through
// readDrilldown and readBucket, which open their own bob_app transaction; here
// that transaction is a savepoint of the test's, so they see the world and
// nothing outlives the test. The pool the reader gets is the only fake.
import { test, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { checkCell, hasDrilldowns, readBucket, readDrilldown } from './drilldown-reader.ts'
import {
  markerOf, paintActorCell, paintActorTotal, remainderOf, summarizeActors, type ActorCell,
} from './drilldown.ts'
import { UnknownChannelError } from './projection-reader.ts'
import { BobConfigError } from './runtime.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const TENANT_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const TENANT_B = 'bbbbbbbb-0000-4000-8000-000000000002'
const WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001' // lag 0
const WEBSITE = 'aaaaaaaa-2222-4000-8000-00000000000b' // lag NULL
const CHAT_B = 'bbbbbbbb-2222-4000-8000-00000000000c'
const METRIC = 'resolved'

const T0 = Date.parse('2026-11-25T10:00:00Z')
const B = 300_000
const at = (i: number) => new Date(T0 + i * B)
const iso = (t: Date) => t.toISOString()

const client = URL ? new pg.Client({ connectionString: URL }) : null
// Decided before any test is defined: a `skip` is read when the test is declared.
await client?.connect()
const present = client ? await hasDrilldowns(client as unknown as pg.PoolClient) : false
after(async () => { await client?.end() })

const live = () => (!URL ? 'BOB_TEST_DATABASE_URL not set' : !present ? 'the database has no Slice 7' : false)

// CI pins a BOb-engine with Slice 7 and sets BOB_REQUIRE_SLICE7=1: there a
// missing Slice 7 is a failure, not twelve skips.
test('the database has Slice 7 when CI says it must', { skip: !URL ? 'BOB_TEST_DATABASE_URL not set' : false }, () => {
  if (process.env.BOB_REQUIRE_SLICE7 === '1') assert.equal(present, true, 'BOB_REQUIRE_SLICE7=1 but the database has no Slice 7')
})

// The reader's pool: its transaction is a savepoint of the test's, and handing
// the connection back resets the role the reader switched to.
function txPool(): pg.Pool {
  const c = client!
  const tx = {
    query: (sql: string, params?: unknown[]) => {
      if (/^BEGIN/.test(sql)) return c.query('SAVEPOINT reader')
      if (sql === 'COMMIT') return c.query('RELEASE SAVEPOINT reader')
      if (sql === 'ROLLBACK') return c.query('ROLLBACK TO SAVEPOINT reader')
      return c.query(sql, params as never)
    },
    release: () => { void c.query('RESET ROLE').catch(() => {}) },
  }
  return { connect: async () => tx } as unknown as pg.Pool
}

async function inTx(fn: (pool: pg.Pool) => Promise<void>) {
  await client!.query('BEGIN')
  try {
    await client!.query(`UPDATE bob.organizations SET telemetry_started_at = '2026-11-01 00:00:00+00' WHERE id = $1`, [TENANT_A])
    await client!.query('SELECT bob.proj_ensure_partition($1::regclass, $2::date)', ['bob.proj_metric_counts', '2026-11-01'])
    await client!.query('SELECT bob.proj_ensure_partition($1::regclass, $2::date)', ['bob.proj_actor_metrics', '2026-11-01'])
    await fn(txPool())
  } finally {
    await client!.query('ROLLBACK')
  }
}

let seq = 0
async function addActor(type: string, { shift = 'live' } = {}): Promise<string> {
  const { rows: [a] } = await client!.query(
    `INSERT INTO bob.actors (org_id, actor_type, display_id, display_name, active)
     VALUES ($1, $2, $3, $4, true) RETURNING id`, [TENANT_A, type, `S7W-${type}-${++seq}`, `Agente ${seq}`])
  await client!.query('INSERT INTO bob.actor_channel_skills (org_id, actor_id, channel_id) VALUES ($1, $2, $3)', [TENANT_A, a.id, WHATSAPP])
  if (shift !== 'none') {
    const [s, e] = shift === 'live' ? [at(-12), at(12)] : [at(-24), at(-12)]
    await client!.query(`INSERT INTO bob.actor_shifts (org_id, actor_id, starts_at, ends_at, status)
                         VALUES ($1, $2, $3, $4, 'scheduled')`, [TENANT_A, a.id, s, e])
  }
  return a.id
}

async function channelRow(value: number, { i = 0, sealed = true, computedAt = null as Date | null, channel = WHATSAPP, type = 'human' } = {}) {
  await client!.query(`
    INSERT INTO bob.proj_metric_counts (org_id, channel_id, actor_type, metric_id, bucket_start,
      event_count, session_count, sealed, computed_at, source_watermark, feeder_version)
    VALUES ($1, $2, $3, $4, $5, $6, $6, $7, coalesce($8::timestamptz, now()), $9, 'bob-web-slice7-test')`,
  [TENANT_A, channel, type, METRIC, at(i), value, sealed, computedAt, at(i + 1)])
}

async function actorRow(actorId: string, value: number, { i = 0 } = {}) {
  await client!.query(`
    INSERT INTO bob.proj_actor_metrics (org_id, actor_id, actor_type, channel_id, metric_id,
      identity_rung_at_interaction, bucket_start, event_count, sealed, source_watermark, feeder_version)
    VALUES ($1, $2, 'human', $3, $4, 'not_applicable', $5, $6, true, $7, 'bob-web-slice7-test')`,
  [TENANT_A, actorId, WHATSAPP, METRIC, at(i), value, at(i + 1)])
}

const Q = { metric: METRIC, actor_type: 'human', channel: WHATSAPP, from: iso(at(0)), to: iso(at(6)) }
const mine = (cells: ActorCell[], id: string) => cells.filter((c) => c.actor_id === id)

describe('the actor level, read as bob_app', () => {
  test('a derived zero, a row, an off-shift human and the remainder', { skip: live() }, async () => {
    await inTx(async (pool) => {
      const derived = await addActor('human')
      const counted = await addActor('human')
      const off = await addActor('human', { shift: 'ended' })
      await channelRow(5)
      await actorRow(counted, 2)
      const r = await readDrilldown(TENANT_A, Q, pool)
      assert.equal(r.present, true)
      // Only the cell that was asked for: one metric, one actor type.
      assert.ok(r.cells.length > 0 && r.cells.every((c) => c.metric === METRIC && c.actor_type === 'human'))
      assert.ok(r.markers.length > 0 && r.markers.every((m) => m.metric === METRIC && m.actor_type === 'human'))
      assert.ok(r.unattributed.every((u) => u.metric === METRIC && u.actor_type === 'human'))

      const d = mine(r.cells, derived)[0]
      assert.deepEqual([d.state, d.value, d.reasons, d.liveness_source], ['observed', 0, ['none_observed'], 'shift'])
      assert.equal(paintActorCell(d, 'technical').text, '0')

      const c = mine(r.cells, counted)[0]
      assert.deepEqual([c.state, c.value, c.liveness_source], ['observed', 2, 'traffic'])

      const o = mine(r.cells, off)[0]
      assert.equal(o.state, 'off_shift')
      assert.equal(o.value, null)
      assert.equal(paintActorCell(o, 'technical').text, 'Fuera de turno')
      const totals = new Map(summarizeActors(r.cells).map((s) => [s.actor_id, s]))
      assert.equal(paintActorTotal(totals.get(off)!, 'viewer').text, 'Fuera de turno')
      assert.equal(totals.get(off)!.total, null)

      // 5 at the channel, 2 with an actor: 3 belong to nobody, and say so.
      assert.deepEqual(remainderOf(r.unattributed, WHATSAPP), { unattributed: 3, exceeds: null, provisional: false })
      // The names come through RLS too.
      assert.ok(r.actors.some((a) => a.id === derived && a.display_name?.startsWith('Agente')))
    })
  })

  test('actors that add up to more than the channel keep their negative remainder', { skip: live() }, async () => {
    await inTx(async (pool) => {
      const a = await addActor('human')
      await channelRow(1)
      await actorRow(a, 4)
      const r = await readDrilldown(TENANT_A, Q, pool)
      assert.deepEqual(remainderOf(r.unattributed, WHATSAPP), { unattributed: null, exceeds: -3, provisional: false })
    })
  })

  test('under a channel bucket that was not observed, no human gets a zero', { skip: live() }, async () => {
    await inTx(async (pool) => {
      const h = await addActor('human')
      // A row on another channel moves the watermark past the bucket, so the
      // missing channel row is not_observed and not pending.
      await client!.query(`
        INSERT INTO bob.proj_metric_counts (org_id, channel_id, actor_type, metric_id, bucket_start,
          event_count, session_count, sealed, computed_at, source_watermark, feeder_version)
        VALUES ($1, 'aaaaaaaa-2222-4000-8000-00000000000a', 'human', $2, $3, 0, 0, true, now(), $4, 'bob-web-slice7-test')`,
      [TENANT_A, METRIC, at(20), at(10)])
      const r = await readDrilldown(TENANT_A, Q, pool)
      for (const c of mine(r.cells, h)) {
        assert.notEqual(c.state, 'observed', `bucket ${iso(c.bucket_start)} was painted observed`)
        assert.ok(c.value === null, 'a figure rides along with a cell that was not observed')
        assert.match(paintActorCell(c, 'technical').text, /^(—|Fuera de turno|Pendiente)$/)
        assert.equal(paintActorCell(c, 'viewer').tone === 'zero', false)
      }
    })
  })
})

describe('D-33, read as bob_app', () => {
  test('a bucket rebuilt after it sealed carries rebuilt_at in the matrix and in the detail', { skip: live() }, async () => {
    await inTx(async (pool) => {
      // lag 0: the deadline is bucket + 5 min + 0 + 5 min. This was written an hour later.
      const rebuilt = new Date(at(0).getTime() + 3600_000)
      await channelRow(5, { computedAt: rebuilt })
      const r = await readDrilldown(TENANT_A, Q, pool)
      const m = markerOf(r.markers, WHATSAPP, at(0))
      assert.equal(m?.rebuilt_at?.getTime(), rebuilt.getTime())
      assert.equal(m?.unvouched, false)
      const b = await readBucket(TENANT_A, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: iso(at(0)) }, pool)
      assert.equal(b.detail?.rebuilt_at?.getTime(), rebuilt.getTime())
      // A rebuilt cell is still observed (Slice 3 §10).
      assert.equal(b.detail?.state, 'observed')
      assert.equal(b.detail?.value, 5)
    })
  })

  test('a bucket sealed inside its cycle has no marker', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await channelRow(5, { computedAt: new Date(at(0).getTime() + 6 * 60_000) })
      const r = await readDrilldown(TENANT_A, Q, pool)
      assert.equal(markerOf(r.markers, WHATSAPP, at(0))?.rebuilt_at, null)
    })
  })

  test('unvouched appears only on a channel that declares coverage_records', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await channelRow(5)
      const before = await readDrilldown(TENANT_A, Q, pool)
      assert.equal(markerOf(before.markers, WHATSAPP, at(0))?.unvouched, false)
      await client!.query(`INSERT INTO bob.channel_capabilities (org_id, channel_id, capability)
                           VALUES ($1, $2, 'coverage_records')`, [TENANT_A, WHATSAPP])
      const after = await readDrilldown(TENANT_A, Q, pool)
      assert.equal(markerOf(after.markers, WHATSAPP, at(0))?.unvouched, true)
      const b = await readBucket(TENANT_A, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: iso(at(0)) }, pool)
      assert.equal(b.detail?.unvouched, true)
      assert.equal(b.detail?.state, 'observed') // option (a): still observed
    })
  })
})

describe('the bucket and its alerts, read as bob_app', () => {
  async function alertOn(value: number) {
    const { rows: [t] } = await client!.query(
      `INSERT INTO bob.threshold_configs (org_id, metric_id, upper_bound, scope_kind, scope_ref)
       VALUES ($1, $2, 10, 'entity', $3) RETURNING id`, [TENANT_A, METRIC, WHATSAPP])
    await client!.query(`INSERT INTO bob.response_rules (org_id, threshold_id, type, name)
                         VALUES ($1, $2, 'alert', 'bob-web-slice7-test')`, [TENANT_A, t.id])
    await channelRow(value)
    await client!.query('SELECT * FROM bob.bob_evaluate_at($1, $2)', [TENANT_A, at(1)])
    return t.id as string
  }

  test('the figure at firing and the current one, and no rebuild when nothing was rebuilt', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await alertOn(50)
      const b = await readBucket(TENANT_A, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: iso(at(0)) }, pool)
      assert.equal(b.alerts.length, 1)
      assert.deepEqual([b.alerts[0].value_at_firing, b.alerts[0].value_now, b.alerts[0].rebuilt_after_firing], [50, 50, false])
    })
  })

  test('an alert whose bucket was rebuilt afterwards shows both figures and says so', { skip: live() }, async () => {
    await inTx(async (pool) => {
      const t = await alertOn(50)
      const { rows: [log] } = await client!.query('SELECT id, value, created_at FROM bob.alert_log WHERE threshold_id = $1', [t])
      await client!.query(`UPDATE bob.proj_metric_counts SET event_count = 3, session_count = 3,
                             computed_at = $1::timestamptz + interval '1 hour'
                           WHERE org_id = $2 AND channel_id = $3 AND metric_id = $4 AND bucket_start = $5`,
      [log.created_at, TENANT_A, WHATSAPP, METRIC, at(0)])
      const r = await readDrilldown(TENANT_A, Q, pool)
      assert.equal(r.alerts.length, 1)
      assert.deepEqual([r.alerts[0].value_at_firing, r.alerts[0].value_now, r.alerts[0].rebuilt_after_firing], [50, 3, true])
      const { rows: [after] } = await client!.query('SELECT value FROM bob.alert_log WHERE id = $1', [log.id])
      assert.equal(Number(after.value), Number(log.value))
    })
  })

  test('a channel with no declared lag says so: null, never 0', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await channelRow(5, { channel: WEBSITE })
      const b = await readBucket(TENANT_A, { channel: WEBSITE, metric: METRIC, actor_type: 'human', bucket: iso(at(0)) }, pool)
      assert.equal(b.detail?.lag_seconds, null)
      assert.equal(b.detail?.rebuilt_at, null) // a channel whose lag is NULL never seals
      assert.ok(b.detail?.affected_frame)
      assert.ok(!('event_name' in (b.detail!.affected_frame as object)))
    })
  })

  test('a bucket with nothing behind it is a state with no figure, never a zero', { skip: live() }, async () => {
    await inTx(async (pool) => {
      const b = await readBucket(TENANT_A, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: iso(at(3)) }, pool)
      assert.ok(b.detail, 'the database returns the cell with its state')
      assert.notEqual(b.detail.state, 'observed')
      assert.equal(b.detail.value, null)
      assert.equal(b.detail.sealed, null) // no projection row behind it: no provenance
      assert.equal(b.detail.computed_at, null)
    })
  })
})

describe('what is asked and what is refused', () => {
  test('another organization\'s channel is unknown, and a bad cell is refused before any read', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await assert.rejects(readDrilldown(TENANT_A, { ...Q, channel: CHAT_B }, pool), UnknownChannelError)
      await assert.rejects(readDrilldown(TENANT_B, { ...Q, channel: WHATSAPP }, pool), UnknownChannelError)
      await assert.rejects(readBucket(TENANT_B, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: iso(at(0)) }, pool), UnknownChannelError)
    })
    for (const bad of [{ metric: 'x; DROP TABLE a', actor_type: 'human' }, { metric: METRIC, actor_type: 'admin' }, { actor_type: 'human' }, {}]) {
      assert.throws(() => checkCell(bad), BobConfigError)
    }
    await assert.rejects(readBucket(TENANT_A, { channel: WHATSAPP, metric: METRIC, actor_type: 'human', bucket: 'ayer' }), BobConfigError)
  })

  test('the claim scopes the read: tenant B reads none of tenant A\'s actors', { skip: live() }, async () => {
    await inTx(async (pool) => {
      await addActor('human')
      await channelRow(5)
      const b = await readDrilldown(TENANT_B, { metric: METRIC, actor_type: 'human', from: iso(at(0)), to: iso(at(6)) }, pool)
      assert.equal(b.cells.some((c) => c.channel_id.startsWith('aaaaaaaa')), false)
      assert.equal(b.actors.some((a) => a.display_id.startsWith('S7W-')), false)
      assert.equal(b.unattributed.length, 0)
    })
  })
})
