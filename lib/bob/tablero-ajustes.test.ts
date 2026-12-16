// BOB-50 wave 3: the settings of the menu. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conAjustes, leerAjustes, leerDestinos, leerReglaContenido, leerRespuesta, leerRegla, METRICAS_DE_ANOMALIA, referenciaVisible, rolVisible, verificacion } from './tablero-ajustes.ts'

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

test('an anomaly rule needs a countable metric and the limits of the base', () => {
  const ok = { name: ' Abandono raro ', metric_id: 'abandoned', direction: 'up', deviation: '3', seasonality: 'none', baseline_days: '7' }
  const r = leerRegla(ok)
  assert.ok(r.ok && r.regla.name === 'Abandono raro' && r.regla.deviation === 3 && r.regla.baseline_days === 7)
  for (const bad of [{ name: '' }, { metric_id: 'response_time' }, { deviation: 0 }, { direction: 'x' }, { seasonality: 'x' }, { baseline_days: 29 }]) {
    assert.equal(leerRegla({ ...ok, ...bad }).ok, false, JSON.stringify(bad))
  }
  assert.equal(leerRegla(null).ok, false)
  assert.ok(!METRICAS_DE_ANOMALIA.includes('interaction_duration'))
})

test('the role is said in words, and an unknown one is not a role', () => {
  assert.equal(rolVisible('viewer'), 'Consulta')
  assert.equal(rolVisible('constructor'), 'Sin rol')
  assert.equal(rolVisible(null), 'Sin rol')
})

const U = '11111111-1111-4111-8111-111111111111'

test('a content rule needs what its condition needs', () => {
  const base = { name: 'R', metric_id: 'temas' }
  assert.equal(leerReglaContenido({ ...base, condition: 'keyword', value: '' }).ok, false)
  assert.equal(leerReglaContenido({ ...base, condition: 'frequency', value: 'x' }).ok, false)
  // A ranking rule asks for its number.
  assert.equal(leerReglaContenido({ ...base, condition: 'ranking', value: '' }).ok, false)
  assert.equal(leerReglaContenido({ ...base, condition: 'ranking', value: 'tres' }).ok, false)
  assert.equal(leerReglaContenido({ ...base, condition: 'ranking', value: '0' }).ok, false)
  assert.equal(leerReglaContenido({ ...base, name: ' ', condition: 'newentry' }).ok, false)
  assert.equal(leerReglaContenido({ ...base, metric_id: 'otra', condition: 'newentry' }).ok, false)
  const r = leerReglaContenido({ ...base, condition: 'newentry', value: 'ignorado' })
  assert.ok(r.ok && r.regla.value === null)
  const p = leerReglaContenido({ ...base, condition: 'ranking', value: ' 3 ' })
  assert.ok(p.ok && p.regla.value === '3')
  const k = leerReglaContenido({ ...base, condition: 'keyword', value: ' queja ' })
  assert.ok(k.ok && k.regla.value === 'queja')
})

test('a response hangs from exactly one parent, and only an action carries an AutoBotz', () => {
  const ok = leerRespuesta({ threshold_id: U, type: 'alert', name: 'A', channel_ids: [U, U] })
  assert.ok(ok.ok && ok.respuesta.parent === 'threshold_id' && ok.respuesta.channel_ids.length === 1)
  assert.equal(leerRespuesta({ type: 'alert' }).ok, false)
  assert.equal(leerRespuesta({ threshold_id: U, text_rule_id: U, type: 'alert' }).ok, false)
  assert.equal(leerRespuesta({ anomaly_rule_id: U, type: 'alert' }).ok, false)
  assert.equal(leerRespuesta({ threshold_id: 'x', type: 'alert' }).ok, false)
  assert.equal(leerRespuesta({ threshold_id: U, type: 'action' }).ok, false)
  assert.equal(leerRespuesta({ threshold_id: U, type: 'alert', autobotz_id: U }).ok, false)
  assert.equal(leerRespuesta({ threshold_id: U, type: 'action', autobotz_id: U }).ok, true)
  assert.equal(leerRespuesta({ threshold_id: U, type: 'alert', channel_ids: ['no'] }).ok, false)
})
