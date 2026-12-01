// The rules of the source-channel screen (Configuración · Canales de origen):
// what a source_key may look like, what lag_seconds and adapter_kind accept,
// and SR-1 (the organization's slug is the box's bzzz.tenant). Pure: the live
// half is channel-sources-db.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ADAPTER_KINDS, CHANNEL_TYPES, SOURCE_KEY, parseNewChannel, parseChannelPatch, sr1,
} from './channel-sources.ts'

test('a source_key has the shape of a Bzzz source name', () => {
  for (const ok of ['pbx', 'ycloud', 'web-tienda', 'a', '0', 'a1-b2', 'x'.repeat(32)]) {
    assert.ok(SOURCE_KEY.test(ok), ok)
  }
  for (const bad of ['', 'PBX', 'pbx ', ' pbx', '-pbx', 'pbx-', 'tenant-a.whatsapp', 'a_b', 'x'.repeat(33),
    '__unset__:bbbbbbbb-2222-4000-8000-000000000002', 'pbx\n', 'pbx\nycloud', 'ñ']) {
    assert.equal(SOURCE_KEY.test(bad), false, JSON.stringify(bad))
  }
})

test('the adapter kinds are the four of D-16', () => {
  assert.deepEqual([...ADAPTER_KINDS].sort(), ['external', 'native_otel', 'signal_maker', 'synthetic'])
})

test('a new channel needs a type, a name and a valid source_key', () => {
  const good = { channel_type: 'voice', display_name: ' Conmutador ', source_key: 'pbx', lag_seconds: '900', adapter_kind: 'external' }
  assert.deepEqual(parseNewChannel(good), {
    ok: true,
    value: { channel_type: 'voice', display_name: 'Conmutador', source_key: 'pbx', lag_seconds: 900, adapter_kind: 'external' },
  })
  assert.equal(parseNewChannel(null).ok, false)
  assert.equal(parseNewChannel({ ...good, channel_type: 'fax' }).ok, false)
  assert.equal(parseNewChannel({ ...good, display_name: '   ' }).ok, false)
  assert.equal(parseNewChannel({ ...good, display_name: 'x'.repeat(121) }).ok, false)
  assert.equal(parseNewChannel({ ...good, source_key: 'Tenant.PBX' }).ok, false)
  assert.equal(parseNewChannel({ ...good, source_key: undefined }).ok, false)
  // The source_key is required on create: there is no sentinel from here.
  assert.equal(parseNewChannel({ ...good, source_key: '' }).ok, false)
})

test('lag_seconds: blank is not declared (NULL), never zero', () => {
  const base = { channel_type: 'voice', display_name: 'V', source_key: 'pbx', adapter_kind: '' }
  for (const blank of ['', null, undefined, '  ']) {
    const r = parseNewChannel({ ...base, lag_seconds: blank })
    assert.ok(r.ok, String(blank))
    if (r.ok) assert.equal(r.value.lag_seconds, null)
  }
  const zero = parseNewChannel({ ...base, lag_seconds: '0' })
  assert.ok(zero.ok)
  if (zero.ok) assert.equal(zero.value.lag_seconds, 0)
  for (const bad of ['-1', '1.5', 'abc', '1e3', '2147483648', 12.5, -3, '0x10']) {
    assert.equal(parseNewChannel({ ...base, lag_seconds: bad }).ok, false, String(bad))
  }
  const num = parseNewChannel({ ...base, lag_seconds: 60 })
  assert.ok(num.ok)
  if (num.ok) assert.equal(num.value.lag_seconds, 60)
})

test('adapter_kind: blank is not declared (NULL); anything else must be one of D-16', () => {
  const base = { channel_type: 'voice', display_name: 'V', source_key: 'pbx', lag_seconds: '' }
  const blank = parseNewChannel({ ...base, adapter_kind: '' })
  assert.ok(blank.ok)
  if (blank.ok) assert.equal(blank.value.adapter_kind, null)
  assert.equal(parseNewChannel({ ...base, adapter_kind: 'synthetics' }).ok, false)
  assert.equal(parseNewChannel({ ...base, adapter_kind: 'OTEL' }).ok, false)
})

test('a patch carries the source_key only when it changes, and then it must be valid', () => {
  const r = parseChannelPatch({ lag_seconds: '300', adapter_kind: 'native_otel' })
  assert.deepEqual(r, { ok: true, value: { lag_seconds: 300, adapter_kind: 'native_otel' } })
  const k = parseChannelPatch({ source_key: 'ycloud', lag_seconds: '', adapter_kind: '' })
  assert.deepEqual(k, { ok: true, value: { source_key: 'ycloud', lag_seconds: null, adapter_kind: null } })
  assert.equal(parseChannelPatch({ source_key: 'tenant-a.whatsapp', lag_seconds: '', adapter_kind: '' }).ok, false)
  assert.equal(parseChannelPatch({ source_key: '', lag_seconds: '', adapter_kind: '' }).ok, false)
  // Fields the screen does not own are refused, not ignored: config can hold secrets.
  assert.equal(parseChannelPatch({ lag_seconds: '', adapter_kind: '', config: {} }).ok, false)
  assert.equal(parseChannelPatch({ lag_seconds: '', adapter_kind: '', org_id: 'x' }).ok, false)
  assert.equal(parseChannelPatch(null).ok, false)
  assert.equal(parseChannelPatch([]).ok, false)
})

test('a new channel refuses fields the screen does not own', () => {
  const good = { channel_type: 'voice', display_name: 'V', source_key: 'pbx', lag_seconds: '', adapter_kind: '' }
  assert.equal(parseNewChannel({ ...good, config: { token: 'x' } }).ok, false)
  assert.equal(parseNewChannel({ ...good, org_id: 'bbbbbbbb-0000-4000-8000-000000000002' }).ok, false)
  assert.equal(parseNewChannel({ ...good, id: 'x' }).ok, false)
})

test('SR-1: the slug must equal the box tenant, and an absent tenant is not a match', () => {
  assert.deepEqual(sr1('tenant-a', 'tenant-a'), { kind: 'match', slug: 'tenant-a' })
  assert.deepEqual(sr1('tenant-a', 'tenant-b'), { kind: 'mismatch', slug: 'tenant-a', tenant: 'tenant-b' })
  assert.deepEqual(sr1('tenant-a', undefined), { kind: 'undeclared', slug: 'tenant-a' })
  assert.deepEqual(sr1('tenant-a', ''), { kind: 'undeclared', slug: 'tenant-a' })
  assert.deepEqual(sr1('tenant-a', '   '), { kind: 'undeclared', slug: 'tenant-a' })
  // Exact: no trimming or case folding turns a mismatch into a match.
  assert.equal(sr1('tenant-a', 'Tenant-A').kind, 'mismatch')
  assert.equal(sr1('tenant-a', 'tenant-a ').kind, 'mismatch')
  assert.deepEqual(sr1(null, 'tenant-a'), { kind: 'no_org' })
})

test('the channel types offered are the ones the base accepts (the live test compares them)', () => {
  assert.ok(CHANNEL_TYPES.includes('voice'))
  assert.ok(CHANNEL_TYPES.includes('website'))
  assert.equal(new Set(CHANNEL_TYPES).size, CHANNEL_TYPES.length)
})
