// BOB-50 2.1: the Actionables panel. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actividad, cifraDe, conPanel, leerPanel, leerSubpestana, tituloDe, type DetalleMetrica, type Panel } from './tablero-panel.ts'
import { interactionsView, rendimientoView, type TableroRead } from './tablero.ts'

const canal = { id: 'a', name: 'Canal Demo', type: 'chat', lag_seconds: null, idle_bound_seconds: null, capabilities: ['resolution'] }
const read: TableroRead = {
  channels: [canal], selected: [canal],
  window: { from: new Date('2026-01-15T10:00:00Z'), to: new Date('2026-01-15T11:00:00Z'), channelIds: ['a'] },
  watermark: null, durations: [{ channel_id: 'a', rows: 1, n: 2, sum_ms: 240_000, open: 0 }], previous: [], cells: null,
  counts: [{ key: 'resolved', actor_type: 'asa', rows: 1, value: 3, open: 0 }], responseTimes: [], totals: null, available: null,
  sentiment: null, status: null,
}
const abre = (panel: string, pestana?: string) => leerPanel({ panel, pestana }) as Panel
const texto = (p: Panel, detalle: DetalleMetrica | null = null) => JSON.stringify(actividad(p, read, 'viewer', detalle))

test('the URL opens only what the board has', () => {
  assert.equal(leerPanel({}), null)
  for (const bad of ['metrica:drop table', 'metrica:', 'canal:', 'otra']) assert.equal(leerPanel({ panel: bad }), null, bad)
  assert.deepEqual(abre('metrica:resolved', 'alertas'), { clave: 'metrica:resolved', pestana: 'alertas', metrica: 'resolved', canal: null, actor: null })
  assert.deepEqual(abre('quien:resolved:human'), { clave: 'quien:resolved:human', pestana: 'actividad', metrica: 'resolved', canal: null, actor: 'human' })
  assert.equal(tituloDe(abre('quien:resolved:asa'), []), 'Resueltos · Agente IA')
  for (const bad of ['quien:resolved:arep', 'quien:response_time:asa', 'quien:resolved', 'quien::user']) assert.equal(leerPanel({ panel: bad }), null, bad)
  assert.equal(abre('tiempo', 'nada').pestana, 'actividad')
  assert.equal(tituloDe(abre('canal:a'), [canal]), 'Canal Demo')
  assert.equal(tituloDe(abre('metrica:escalations'), []), 'Derivaciones')
})

test('opening and closing keeps the period and the channels', () => {
  assert.equal(conPanel('periodo=hoy&canales=a', 'tiempo', 'alertas'), '/?periodo=hoy&canales=a&panel=tiempo&pestana=alertas')
  assert.equal(conPanel('periodo=hoy&panel=tiempo&pestana=alertas', null), '/?periodo=hoy')
  assert.equal(conPanel('panel=tiempo', null), '/')
})

test('Configuración opens on Umbrales; its other tabs live in ?sub and leave with the panel', () => {
  assert.equal(leerSubpestana({}), 'umbrales')
  assert.equal(leerSubpestana({ sub: 'nada' }), 'umbrales')
  assert.equal(leerSubpestana({ sub: 'anomalias' }), 'anomalias')
  assert.equal(conPanel('periodo=hoy', 'metrica:resolved', 'configuracion', 'autocomm'), '/?periodo=hoy&panel=metrica%3Aresolved&pestana=configuracion&sub=autocomm')
  assert.equal(conPanel('panel=tiempo', 'tiempo', 'configuracion', 'umbrales'), '/?panel=tiempo&pestana=configuracion')
  // Another tab, or closing, drops it.
  assert.equal(conPanel('panel=tiempo&pestana=configuracion&sub=autobotz', 'tiempo', 'alertas'), '/?panel=tiempo&pestana=alertas')
  assert.equal(conPanel('panel=tiempo&pestana=configuracion&sub=autobotz', null), '/')
})

test('the header shows the figure the board shows for what was clicked, and none where there is none', () => {
  const fila = rendimientoView(read, 'viewer').find((r) => r.id === 'resolved')!
  assert.deepEqual(cifraDe(abre('metrica:resolved'), read, 'viewer')?.valor, fila.total)
  assert.deepEqual(cifraDe(abre('quien:resolved:asa'), read, 'viewer')?.valor, fila.cells.asa)
  assert.deepEqual(cifraDe(abre('canal:a'), read, 'viewer')?.valor, interactionsView(read, 'viewer').channels[0].count)
  const t = cifraDe(abre('tiempo'), read, 'viewer')
  assert.equal(t?.valor.tone, 'value')
  assert.ok(t?.unidad)
  for (const sin of ['sesiones', 'nps', 'temas']) assert.equal(cifraDe(abre(sin), read, 'viewer'), null, sin)
})

test('a metric shows its actors, its channels and its newest buckets; no row is never 0', () => {
  const t = texto(abre('metrica:resolved'), {
    porCanal: [{ channel_id: 'a', actor_type: 'asa', value: 3 }],
    recientes: [{ channel_id: 'a', bucket_start: new Date('2026-01-15T10:55:00Z'), value: 3, open: true }],
  })
  // The instant travels whole: the browser writes it in the reader's own zone.
  assert.match(t, /"etiqueta":"Canal Demo","cuando":"2026-01-15T10:55:00.000Z"/)
  assert.doesNotMatch(t, /10:55 ·|UTC/)
  assert.match(t, /"Agente humano","valores":\[\{"tone":"noRow","text":"—"/)
  assert.match(texto(abre('metrica:resolved')), /No se pudo leer el detalle/)
})

test('what BOb does not receive says so', () => {
  for (const clave of ['sesiones', 'nps', 'temas', 'lista-acciones', 'preguntas', 'palabras', 'calidad']) {
    const b = actividad(abre(clave), read, 'viewer', null)
    assert.equal(b.length, 1)
    assert.equal(b[0].tipo, 'nota', clave)
  }
  assert.match(texto(abre('canal:a')), /Salud técnica/)
  assert.match(texto(abre('tiempo')), /2\.0 min/)
})

const limite = (over = {}) => ({
  id: 't', metric_id: 'interaction_duration', scope_kind: 'company', scope_ref: null, upper_bound: 120, lower_bound: null, ...over,
})
const tiempo = (limites?: Parameters<typeof actividad>[4]) =>
  JSON.stringify(actividad(abre('tiempo'), read, 'viewer', null, limites))

test('Tiempo Prom. shows its real limit, or that it has none (BOB-50)', () => {
  const t = tiempo({ evalua: true, filas: [limite(), limite({ id: 'u', scope_kind: 'entity', scope_ref: 'a', upper_bound: null, lower_bound: 30 })] })
  assert.doesNotMatch(t, /todavía no evalúa/)
  assert.match(t, /"Toda la organización","valores":\[\{"tone":"value","text":"2 min"/)
  assert.match(t, /"Canal: Canal Demo","valores":\[\{"tone":"noRow","text":"—"[^\]]*"text":"0.5 min"/)
  assert.match(tiempo({ evalua: true, filas: [] }), /no tiene límite/)
  assert.match(tiempo(null), /No se pudieron leer los límites/)
  // Before BOb-engine 0.2 nothing compares an average with a limit.
  assert.match(tiempo({ evalua: false, filas: [limite()] }), /todavía no evalúa límites de duración/)
})

test('Sesiones says BOb does not receive it yet', () => {
  assert.match(texto(abre('sesiones')), /BOb todavía no recibe este dato/)
})
