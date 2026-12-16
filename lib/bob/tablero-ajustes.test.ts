// BOB-50 wave 3: the settings of the menu. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conAjustes, leerAjustes, leerDestinos } from './tablero-ajustes.ts'

test('the URL opens only a known section, keeping the period', () => {
  assert.equal(leerAjustes({ ajustes: 'constructor' }), null)
  assert.equal(leerAjustes({ ajustes: 'autocomm' }), 'autocomm')
  assert.equal(conAjustes('periodo=hoy&panel=tiempo', 'autocomm'), '/?periodo=hoy&ajustes=autocomm')
  assert.equal(conAjustes('periodo=hoy&ajustes=autocomm', null), '/?periodo=hoy')
})

test('destinations are checked by medium, and Slack never takes a web address (a key)', () => {
  assert.deepEqual(leerDestinos('email', 'a@example.com, b@example.com\na@example.com'), { ok: true, values: ['a@example.com', 'b@example.com'] })
  assert.equal(leerDestinos('email', 'sin-arroba').ok, false)
  assert.equal(leerDestinos('sms', '+57 300 000 0000').ok, true)
  assert.equal(leerDestinos('call', 'abc').ok, false)
  assert.equal(leerDestinos('slack', '#equipo-demo').ok, true)
  assert.equal(leerDestinos('slack', 'https://hooks.example.test/x').ok, false)
  assert.equal(leerDestinos('email', '  ').ok, false)
})
