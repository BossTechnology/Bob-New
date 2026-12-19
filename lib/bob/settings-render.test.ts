// Canales de origen (app/_tablero/canales.tsx), inside «Identidad, idioma y
// canales», rendered as it ships (render-pages.ts).
// - a viewer reads the channels in plain words, with no form and no column names;
// - admin and analyst see source_key, lag and adapter, and the editors;
// - with SR-1 broken or not checkable, the reason is shown and no editor is;
// - the unset sentinel is said in words, never printed as a key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { appUrl, registerPageHooks } from './render-pages.ts'
import { audienceFor } from './screen-copy.ts'
import type { ChannelSourcesRead } from './channel-sources-db.ts'
import type { Sr1 } from './channel-sources.ts'

registerPageHooks()
process.env.BOB_ORG_ID = '00000000-0000-4000-8000-000000000000'


const READ = (s: Sr1): ChannelSourcesRead => ({
  sr1: s,
  channels: [
    { id: '11111111-1111-4111-8111-111111111111', channel_type: 'voice', display_name: 'Conmutador Demo',
      source_key: 'pbx', key_unset: false, key_locked: false, lag_seconds: 900, adapter_kind: 'external', active: true },
    { id: '22222222-2222-4222-8222-222222222222', channel_type: 'whatsapp', display_name: 'WhatsApp Demo',
      source_key: '__unset__:22222222-2222-4222-8222-222222222222', key_unset: true, key_locked: false, lag_seconds: null, adapter_kind: null, active: true },
  ],
})
const MATCH: Sr1 = { kind: 'match', slug: 'bzzz-demo-01' }

// As «Identidad, idioma y canales» renders it; admin alone edits.
async function render(role: string, read: ChannelSourcesRead): Promise<string> {
  const { CanalesDeOrigen } = await import(appUrl('app/_tablero/canales.tsx'))
  return renderToStaticMarkup(createElement(CanalesDeOrigen, { a: audienceFor(role), canEdit: role === 'admin', read: read }))
}

test('a viewer reads the channels without forms or jargon', async () => {
  const html = await render('viewer', READ(MATCH))
  assert.match(html, /Conmutador Demo/)
  assert.match(html, /WhatsApp Demo/)
  assert.doesNotMatch(html, /<form/)
  assert.match(html, /WhatsApp Demo[\s\S]*?Sin declarar/)
  assert.doesNotMatch(html, /En vivo/)
  for (const jargon of ['source_key', 'lag_seconds', 'adapter_kind', 'SR-1', '__unset__', 'BOB_VECINOS_TENANT', 'native_otel']) {
    assert.equal(html.includes(jargon), false, `viewer sees ${jargon}`)
  }
})

for (const role of ['admin', 'analyst']) {
  test(`${role} sees the three columns; only admin gets the editors`, async () => {
    const html = await render(role, READ(MATCH))
    assert.match(html, /source_key/)
    assert.match(html, /pbx/)
    assert.match(html, /900/)
    assert.match(html, /external/)
    if (role === 'admin') assert.match(html, /<form/)
    else assert.doesNotMatch(html, /<form/)
    // The sentinel is said in words; the raw key is not printed.
    assert.equal(html.includes('__unset__'), false)
    assert.match(html, /sin clave de fuente/i)
    // An undeclared lag is not zero: the WhatsApp row (lag NULL) says so, and no row reads 0 s.
    assert.match(html, /WhatsApp Demo[\s\S]*?no declarado \(NULL/)
    assert.doesNotMatch(html, />0 s/)
  })
}

for (const s of [
  { kind: 'mismatch', slug: 'bzzz-demo-01', tenant: 'bzzz-demo-02' },
  { kind: 'undeclared', slug: 'bzzz-demo-01' },
] as Sr1[]) {
  test(`SR-1 ${s.kind}: the reason is shown and no editor is`, async () => {
    const html = await render('admin', READ(s))
    assert.match(html, /SR-1/)
    assert.doesNotMatch(html, /<form/)
  })
}

test('a locked key is shown disabled, with the reason, while lag and adapter stay editable', async () => {
  const read = READ(MATCH)
  read.channels[0] = { ...read.channels[0], key_locked: true }
  const html = await render('admin', read)
  const forms = html.split('<form').slice(1)
  const locked = forms.find((f) => f.includes('value="pbx"'))
  assert.ok(locked, 'the editor of the locked channel is rendered')
  assert.match(locked!, /<input[^>]*value="pbx"[^>]*disabled=""|<input[^>]*disabled=""[^>]*value="pbx"/)
  assert.match(locked!, /ya recibe datos/)
  assert.match(locked!, /placeholder="no declarado"/)
  // The sentinel channel's editor is not locked.
  const open = forms.find((f) => !f.includes('value="pbx"') && f.includes('placeholder="sin clave"'))
  assert.ok(open)
  assert.doesNotMatch(open!.split('</label>')[0], /disabled/)
})
