// Configuración · Canales de origen against the schema `bob` as bob_app, on
// BOb-engine's two-tenant fixture (load-bob-world.mjs). Needs
// BOB_TEST_DATABASE_URL, like thresholds-db.test.ts. Every row a test writes
// lives inside one transaction that is rolled back (rollback-pool.ts).
//
// What it proves: the read is the box's org only and never carries `config`;
// the unset sentinel comes from bob_source_key_unset(); a write lands under the
// box's org with the three columns as given (NULL stays NULL); SR-1 refuses
// before anything is written; the unique (org_id, source_key) answers 409; a
// channel of another org is not found, not updated; and the channel types
// offered are exactly the ones the base's CHECK accepts.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rollbackPool, type RollbackPool } from './rollback-pool.ts'
import { ApiError } from '../api-response.ts'
import { createChannelSource, readChannelSources, updateChannelSource } from './channel-sources-db.ts'
import { CHANNEL_TYPES } from './channel-sources.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const A_WHATSAPP = 'aaaaaaaa-2222-4000-8000-000000000001'
const B_VOICE = 'bbbbbbbb-2222-4000-8000-000000000002'
const TENANT_A = { BOB_VECINOS_TENANT: 'tenant-a' }
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'

let rb: RollbackPool
before(async () => { if (URL) rb = await rollbackPool(URL) })
after(async () => { await rb?.end() })
beforeEach(async () => { if (rb) await rb.owner.query('SAVEPOINT test') })
afterEach(async () => { if (rb) await rb.owner.query('ROLLBACK TO SAVEPOINT test') })

const NEW = { channel_type: 'voice', display_name: 'Conmutador', source_key: 'pbx', lag_seconds: 900, adapter_kind: 'external' as const }

async function rowOf(id: string) {
  const { rows } = await rb.owner.query(
    'SELECT org_id, channel_type, display_name, source_key, lag_seconds, adapter_kind FROM bob.channels WHERE id = $1', [id])
  return rows[0] ?? null
}

test('the read is the box org only, with the sentinel from the base and no config', { skip }, async () => {
  await rb.owner.query(`UPDATE bob.channels SET config = '{"api_key":"sk-test-xxx"}' WHERE id = $1`, [A_WHATSAPP])
  // What the base holds for each org, read as the owner: discovered, not listed.
  const idsOf = async (org: string) => (await rb.owner.query(
    'SELECT id FROM bob.channels WHERE org_id = $1 ORDER BY id', [org])).rows.map((r) => r.id as string)
  const a = await readChannelSources(A, TENANT_A, rb.pool)
  assert.equal(a.sr1.kind, 'match')
  assert.deepEqual(a.channels.map((c) => c.id).sort(), await idsOf(A))
  const wa = a.channels.find((c) => c.id === A_WHATSAPP)!
  assert.equal(wa.key_unset, false)
  assert.equal(wa.source_key, 'tenant-a.whatsapp')
  assert.equal(JSON.stringify(a).includes('sk-test-xxx'), false, 'config must not be read')
  assert.equal(a.channels.some((c) => 'config' in c), false)

  const b = await readChannelSources(B, { BOB_VECINOS_TENANT: 'tenant-b' }, rb.pool)
  assert.deepEqual(b.channels.map((c) => c.id).sort(), await idsOf(B))
  assert.equal(b.channels.some((c) => c.id === A_WHATSAPP), false)
  // The fixture's B voice channel is on the sentinel: configured, not yet emitting.
  const voice = b.channels.find((c) => c.id === B_VOICE)!
  assert.equal(voice.key_unset, true)
  assert.equal(voice.adapter_kind, null)
})

test('the read reports SR-1 as it is: mismatch and undeclared are not a match', { skip }, async () => {
  assert.deepEqual((await readChannelSources(A, { BOB_VECINOS_TENANT: 'tenant-b' }, rb.pool)).sr1,
    { kind: 'mismatch', slug: 'tenant-a', tenant: 'tenant-b' })
  assert.deepEqual((await readChannelSources(A, {}, rb.pool)).sr1, { kind: 'undeclared', slug: 'tenant-a' })
})

test('a new channel lands under the box org with the three columns as given', { skip }, async () => {
  const saved = await createChannelSource(A, NEW, TENANT_A, rb.pool)
  assert.deepEqual(await rowOf(saved.id), {
    org_id: A, channel_type: 'voice', display_name: 'Conmutador', source_key: 'pbx', lag_seconds: 900, adapter_kind: 'external',
  })
  // NULL is "not declared" and stays NULL, never 0.
  const undeclared = await createChannelSource(A, { ...NEW, source_key: 'pbx-2', lag_seconds: null, adapter_kind: null }, TENANT_A, rb.pool)
  const r = await rowOf(undeclared.id)
  assert.equal(r.lag_seconds, null)
  assert.equal(r.adapter_kind, null)
  // B does not see it.
  const b = await readChannelSources(B, { BOB_VECINOS_TENANT: 'tenant-b' }, rb.pool)
  assert.equal(b.channels.some((c) => c.id === saved.id), false)
})

test('SR-1 refuses a write before anything is written', { skip }, async () => {
  const count = async () => Number((await rb.owner.query('SELECT count(*) FROM bob.channels WHERE org_id = $1', [A])).rows[0].count)
  const before = await count()
  for (const env of [{ BOB_VECINOS_TENANT: 'tenant-b' }, {}]) {
    await assert.rejects(createChannelSource(A, NEW, env, rb.pool),
      (e: unknown) => e instanceof ApiError && e.status === 409 && /SR-1/.test(e.message))
    await assert.rejects(updateChannelSource(A, A_WHATSAPP, { lag_seconds: 5, adapter_kind: null }, env, rb.pool),
      (e: unknown) => e instanceof ApiError && e.status === 409 && /SR-1/.test(e.message))
  }
  assert.equal(await count(), before)
  assert.equal((await rowOf(A_WHATSAPP)).lag_seconds, 0)
})

test('a repeated source_key in the org is a 409 with words, not a 500', { skip }, async () => {
  await createChannelSource(A, NEW, TENANT_A, rb.pool)
  await assert.rejects(createChannelSource(A, { ...NEW, display_name: 'Otro' }, TENANT_A, rb.pool),
    (e: unknown) => e instanceof ApiError && e.status === 409 && /clave de fuente/.test(e.message))
})

test('an update changes only what it carries; the source_key stays when not sent', { skip }, async () => {
  await rb.owner.query('UPDATE bob.organizations SET telemetry_started_at = NULL WHERE id = $1', [A])
  const saved = await updateChannelSource(A, A_WHATSAPP, { lag_seconds: null, adapter_kind: 'native_otel' }, TENANT_A, rb.pool)
  assert.equal(saved.id, A_WHATSAPP)
  assert.deepEqual(await rowOf(A_WHATSAPP), {
    org_id: A, channel_type: 'whatsapp', display_name: 'WhatsApp', source_key: 'tenant-a.whatsapp',
    lag_seconds: null, adapter_kind: 'native_otel',
  })
  await updateChannelSource(A, A_WHATSAPP, { source_key: 'ycloud', lag_seconds: 60, adapter_kind: 'external' }, TENANT_A, rb.pool)
  assert.equal((await rowOf(A_WHATSAPP)).source_key, 'ycloud')
})

test('a channel of another org is not found, and is left as it was', { skip }, async () => {
  const before = await rowOf(B_VOICE)
  await assert.rejects(updateChannelSource(A, B_VOICE, { lag_seconds: 1, adapter_kind: 'external' }, TENANT_A, rb.pool),
    (e: unknown) => e instanceof ApiError && e.status === 404)
  assert.deepEqual(await rowOf(B_VOICE), before)
})

test('the channel types offered are exactly what the base CHECK accepts', { skip }, async () => {
  const { rows } = await rb.owner.query(`
    SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conrelid = 'bob.channels'::regclass AND conname = 'channels_channel_type_check'`)
  assert.equal(rows.length, 1, 'channels_channel_type_check not found')
  const inBase = [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m: RegExpMatchArray) => m[1]).sort()
  assert.ok(inBase.length > 0, `no values parsed from ${rows[0].def}`)
  assert.deepEqual([...CHANNEL_TYPES].sort(), inBase)
})

// The key of a channel that already receives data is not changed from the
// screen, as the slug is frozen once telemetry_started_at is set (D-18): after
// that, a new key is a migration of the history, not an edit. The org marker
// is the one BOb has; a channel on the unset sentinel has never emitted, so
// declaring its first key is allowed.
const telemetry = (org: string, at: string | null) =>
  rb.owner.query('UPDATE bob.organizations SET telemetry_started_at = $2 WHERE id = $1', [org, at])

test('with telemetry, changing the key of an emitting channel is a 409 and nothing changes', { skip }, async () => {
  await telemetry(A, '2026-11-01T00:00:00Z')
  await assert.rejects(
    updateChannelSource(A, A_WHATSAPP, { source_key: 'ycloud', lag_seconds: 30, adapter_kind: 'external' }, TENANT_A, rb.pool),
    (e: unknown) => e instanceof ApiError && e.status === 409 && /recibe datos/.test(e.message))
  assert.deepEqual(await rowOf(A_WHATSAPP), {
    org_id: A, channel_type: 'whatsapp', display_name: 'WhatsApp', source_key: 'tenant-a.whatsapp',
    lag_seconds: 0, adapter_kind: 'signal_maker',
  })
})

test('with telemetry, lag and adapter still change, and sending the same key is not a change', { skip }, async () => {
  await telemetry(A, '2026-11-01T00:00:00Z')
  await updateChannelSource(A, A_WHATSAPP, { lag_seconds: 45, adapter_kind: null }, TENANT_A, rb.pool)
  assert.equal((await rowOf(A_WHATSAPP)).lag_seconds, 45)
  await rb.owner.query("UPDATE bob.channels SET source_key = 'pbx' WHERE id = $1", [A_WHATSAPP])
  await updateChannelSource(A, A_WHATSAPP, { source_key: 'pbx', lag_seconds: 50, adapter_kind: null }, TENANT_A, rb.pool)
  assert.equal((await rowOf(A_WHATSAPP)).lag_seconds, 50)
})

test('with telemetry, a channel on the sentinel takes its first key', { skip }, async () => {
  await telemetry(A, '2026-11-01T00:00:00Z')
  await rb.owner.query("UPDATE bob.channels SET source_key = '__unset__:' || id::text WHERE id = $1", [A_WHATSAPP])
  await updateChannelSource(A, A_WHATSAPP, { source_key: 'ycloud', lag_seconds: null, adapter_kind: null }, TENANT_A, rb.pool)
  assert.equal((await rowOf(A_WHATSAPP)).source_key, 'ycloud')
})

test('without telemetry the key changes (a typo before data is a correction)', { skip }, async () => {
  await telemetry(A, null)
  await updateChannelSource(A, A_WHATSAPP, { source_key: 'ycloud', lag_seconds: null, adapter_kind: null }, TENANT_A, rb.pool)
  assert.equal((await rowOf(A_WHATSAPP)).source_key, 'ycloud')
})

test('the read says which keys are locked', { skip }, async () => {
  // The marker is set once and never cleared (D-18), so: first without, then with.
  await rb.owner.query("UPDATE bob.channels SET source_key = '__unset__:' || id::text WHERE id = 'aaaaaaaa-2222-4000-8000-00000000000a'")
  const before = await readChannelSources(A, TENANT_A, rb.pool)
  assert.equal(before.channels.some((c) => c.key_locked), false)
  await telemetry(A, '2026-11-01T00:00:00Z')
  const r = await readChannelSources(A, TENANT_A, rb.pool)
  assert.equal(r.channels.find((c) => c.id === A_WHATSAPP)!.key_locked, true)
  assert.equal(r.channels.find((c) => c.id === 'aaaaaaaa-2222-4000-8000-00000000000a')!.key_locked, false)
})

test('with telemetry, a channel declared now comes back locked like the rest', { skip }, async () => {
  await telemetry(A, '2026-11-01T00:00:00Z')
  const c = await createChannelSource(A, NEW, TENANT_A, rb.pool)
  assert.equal(c.key_locked, true)
})
