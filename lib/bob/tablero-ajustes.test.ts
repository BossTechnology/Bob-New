// BOB-50 wave 3: the settings of the menu. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conAjustes, leerAjustes, leerDestinos, referenciaVisible, verificacion } from './tablero-ajustes.ts'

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

test('a verification expires after 30 days, and an address never shows its path', () => {
  const ahora = new Date('2026-12-16T12:00:00Z')
  assert.equal(verificacion('unverified', null, ahora), 'Sin verificar')
  assert.equal(verificacion('failed', new Date(ahora), ahora), 'La verificación falló')
  assert.equal(verificacion('ok', new Date('2026-12-01T00:00:00Z'), ahora), 'Verificado')
  assert.equal(verificacion('ok', new Date('2026-11-01T00:00:00Z'), ahora), 'Verificación vencida')
  assert.equal(referenciaVisible('https://user:clave@hooks.example.test/t/clave?k=1'), 'hooks.example.test')
  assert.equal(referenciaVisible('flujo-reinicio'), 'flujo-reinicio')
})
