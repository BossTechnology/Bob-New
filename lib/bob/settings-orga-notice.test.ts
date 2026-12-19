// BOb-43 · slice-4 §10: in the channel editor, the channel that declares
// orga_conversation says that removing it turns that channel's sentiment off.
// Only the notice: no control is added. Rendered as it ships in Canales de
// origen (app/_tablero/canales.tsx, render-pages.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { appUrl, registerPageHooks } from './render-pages.ts'
import { audienceFor } from './screen-copy.ts'
import type { ChannelSourceRow, ChannelSourcesRead } from './channel-sources-db.ts'

registerPageHooks()
process.env.BOB_ORG_ID = '00000000-0000-4000-8000-000000000000'


const base = (id: string, name: string): ChannelSourceRow => ({
  id, channel_type: 'chat', display_name: name, source_key: 'chat-demo', key_unset: false,
  key_locked: false, lag_seconds: 900, adapter_kind: 'external', active: true,
})
const WITH = base('11111111-1111-4111-8111-111111111111', 'Chat Con Sentimiento')
const WITHOUT = base('22222222-2222-4222-8222-222222222222', 'Chat Sin Sentimiento')
const read = (a: boolean | undefined, b: boolean | undefined): ChannelSourcesRead => ({
  sr1: { kind: 'match', slug: 'bzzz-demo-01' },
  channels: [{ ...WITH, orga_conversation: a }, { ...WITHOUT, source_key: 'chat-demo-2', orga_conversation: b }],
})

// As «Identidad, idioma y canales» renders it; admin alone edits.
async function render(role: string, r: ChannelSourcesRead): Promise<string> {
  const { CanalesDeOrigen } = await import(appUrl('app/_tablero/canales.tsx'))
  return renderToStaticMarkup(createElement(CanalesDeOrigen, { a: audienceFor(role), canEdit: role === 'admin', read: r }))
}
const NOTICE = /Quitar la capacidad <code>orga_conversation<\/code> apaga el sentimiento de este canal/g
const controls = (html: string) => (html.match(/<(input|select|button|textarea)\b/g) ?? []).length

test('the channel that has orga_conversation carries the notice, and only that one', async () => {
  const html = await render('admin', read(true, false))
  assert.equal(html.match(NOTICE)?.length, 1)
  assert.match(html, /Chat Con Sentimiento[\s\S]*?orga_conversation[\s\S]*?Chat Sin Sentimiento/)
})

test('no channel with it, or a failed capability read: no notice', async () => {
  assert.equal(NOTICE.test(await render('admin', read(false, false))), false)
  assert.equal(NOTICE.test(await render('admin', read(undefined, undefined))), false)
})

test('the notice adds no control, and the viewer does not get it', async () => {
  const withNotice = await render('admin', read(true, true))
  const without = await render('admin', read(false, false))
  assert.equal(controls(withNotice), controls(without))
  assert.doesNotMatch(await render('viewer', read(true, true)), /orga_conversation/)
})
