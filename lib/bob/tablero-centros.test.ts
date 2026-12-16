// BOB-50 2.3 to 2.5: the intelligence centres. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  alertasDelTablero, conCentro, enCola, tarjetaAnomalia, tarjetaConfigurada, filtrarAlertas, leerCentro, patrones, tarjetaAccion, tarjetaAlerta, CENTROS, FILTROS_ACCION, FILTROS_ALARMA, FILTROS_ALERTA, FILTROS_ANOMALIA,
} from './tablero-centros.ts'
import { PESTANAS } from './tablero-panel.ts'
import type { AlertItem } from './alerts-db.ts'

const at = (m: number) => new Date(Date.UTC(2026, 0, 15, 10, m))
const alert = (id: string, over: Partial<AlertItem> = {}): AlertItem => ({
  id, alert_type: 'upper', kind: 'fired', severity: 'warning', metric_id: 'abandoned', metric_name: 'abandoned', value: 12, threshold: 10,
  channel_id: 'a', channel_name: 'Canal Demo', actor_type: 'user', bucket_start: at(5), created_at: at(6), subject_key: `s${id}`,
  threshold_id: 't', escalates_alert_id: null, suppressed: [], ...over,
})
const window = { from: at(0), to: at(10), channelIds: ['a'] }

test('the URL opens only the four centres', () => {
  assert.equal(leerCentro({ centro: 'otro' }), null)
  assert.equal(leerCentro({ centro: 'constructor' }), null)
  assert.deepEqual(leerCentro({ centro: 'alertas' }), { centro: 'alertas', filtro: 'todas' })
  assert.equal(conCentro('periodo=hoy&panel=tiempo', 'alertas', 'criticas'), '/?periodo=hoy&centro=alertas&filtro=criticas')
  assert.equal(conCentro('periodo=hoy&centro=alertas&filtro=criticas', null), '/?periodo=hoy')
})

test('the period, plus what is still open, of the chosen channels (FR-01)', () => {
  const old = at(-60)
  const r = alertasDelTablero([
    alert('new'), alert('open-old', { bucket_start: old }),
    alert('rec', { bucket_start: old, alert_type: 'recovery', kind: 'recovered', subject_key: 'x' }),
    alert('was', { bucket_start: old, subject_key: 'x' }),
    alert('other', { channel_id: 'z' }),
  ], window)
  assert.deepEqual(r.lista.map((a) => a.id), ['new', 'open-old'])
})

test('a card wears the engine severity; a recovery is green', () => {
  assert.equal(tarjetaAlerta(alert('1')).tono, 'advertencia')
  assert.equal(tarjetaAlerta(alert('1', { severity: 'critical' })).tono, 'critica')
  assert.equal(tarjetaAlerta(alert('1', { alert_type: 'recovery', kind: 'recovered', severity: 'critical' })).tono, 'recuperada')
  const t = tarjetaAlerta(alert('1'))
  assert.deepEqual([t.titulo, t.lineas], ['Abandonados', ['Valor 12 · límite 10', 'Canal Demo · Cliente']])
})

test('pills filter, patterns count, and no alert means no pattern', () => {
  const list = [alert('1', { severity: 'critical' }), alert('2'), alert('3', { alert_type: 'recovery', metric_id: 'resolved' })]
  assert.deepEqual(filtrarAlertas(list, 'criticas').map((a) => a.id), ['1'])
  assert.deepEqual(filtrarAlertas(list, 'recuperadas').map((a) => a.id), ['3'])
  assert.deepEqual(patrones(list), ['Métrica más frecuente: Abandonados (2 de 2).', 'Críticas: 1 de 2.'])
  assert.deepEqual(patrones([]), [])
})

test('no intention state ever reads as sent', () => {
  for (const state of ['queued', 'awaiting_approval', 'drained', 'suppressed', 'other']) {
    const t = tarjetaAccion({ id: 'i', alert_log_id: '1', state, alert_type: 'upper', metric_id: 'abandoned', metric_name: 'x', channel_name: null, created_at: at(1), drained_at: null })
    assert.doesNotMatch(t.tipo, /enviad[oa]\b(?<!sin enviar)|entregad/i, state)
  }
})

test('a detection shows as it came; evidence is for the technical reader', () => {
  const d = { org_id: 'o', source: 'flink', detection_id: 'd1', channel_id: null, detection: 'Caída de tráfico', detected_at: at(1), confidence: 0.87,
    infra_evidence: { pod: 'x' }, business_evidence: null, correlation_id: null, source_watermark: null, reasons: [] }
  const v = tarjetaAnomalia(d, () => 'Canal', 'viewer')
  assert.deepEqual([v.titulo, v.tipo, v.lineas], ['Caída de tráfico', 'Toda la organización', ['Confianza 87 %']])
  assert.equal(tarjetaAnomalia(d, () => 'Canal', 'technical').lineas.length, 2)
  assert.equal(tarjetaAnomalia({ ...d, detection: 'escalation_spike' }, () => 'Canal', 'viewer').titulo, 'Anomalía detectada')
  assert.equal(tarjetaAnomalia({ ...d, detection: 'escalation_spike' }, () => 'Canal', 'technical').titulo, 'escalation_spike')
  assert.deepEqual(tarjetaAnomalia({ ...d, confidence: null }, () => 'Canal', 'viewer').lineas, [])
})

test('only what waits to be transmitted is «en cola»; a configured rule says from where', () => {
  assert.deepEqual(['queued', 'awaiting_approval', 'drained', 'suppressed'].map((state) => enCola({ state })), [true, true, false, false])
  assert.deepEqual(tarjetaConfigurada({ id: 'r', nombre: 'Reiniciar', metrica: 'abandoned', alcance: null, nivel: null }).lineas, ['Al pasar el límite'])
})

test('the centres speak Spanish; product names stay (BOB-50)', () => {
  const textos = [CENTROS, FILTROS_ALERTA, FILTROS_ANOMALIA, FILTROS_ALARMA, FILTROS_ACCION, PESTANAS]
    .flatMap((x) => Object.values(x).flat())
  for (const t of textos) assert.doesNotMatch(t, /Intelligence|Critical|Warning|Recovered|Responses|^Active$|Resolved|Activity|Alert |Action |Alarm /, t)
  assert.ok(textos.includes('BObee'))
})
