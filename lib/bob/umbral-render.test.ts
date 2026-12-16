// The dashboard's Configuración tab, rendered with invented data: the demo's
// threshold (which bound, Enabled, Peak-Time Exception, windows with a day set)
// and nothing of the old screen's seven day boxes or time-zone selector.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { registerPageHooks } from './render-pages.ts'
import { conGrupo, diasDeGrupo, grupoDeVentana, nuevaVentana } from './tablero-umbral.ts'

registerPageHooks()

const base = {
  metricId: 'resolved', duracion: false, upper: 1000, lower: null, peakMode: 'manual',
  windows: [{ start: '09:00', end: '11:00', days: [1, 2, 3, 4, 5] }, { start: '14:00', end: '16:00' }],
  zonas: true, cooldown: null, escalation: null, dwell: null,
}

async function pinta(props: object, hijos?: unknown) {
  const mod = await import(pathToFileURL(resolve('app/_tablero/umbral.tsx')).href)
  return renderToStaticMarkup(createElement(mod.Umbral, { t: base, puedeEditar: true, ...props }, hijos as never))
}

test('three day sets per window, no day boxes and no zone selector', async () => {
  const html = await pinta({})
  assert.match(html, /Excepción en hora pico/)
  assert.match(html, /Manual/); assert.match(html, /Observado/); assert.match(html, /Apagado/)
  assert.equal(html.match(/type="time"/g)?.length, 4)
  assert.equal(html.match(/aria-label="Días"/g)?.length, 2)
  assert.match(html, /<option value="weekdays" selected="">Entre semana/)
  assert.match(html, /<option value="all" selected="">Todos los días/)
  assert.match(html, /Fines de semana/)
  assert.doesNotMatch(html, /Zona horaria/)
  assert.doesNotMatch(html, /type="checkbox"[^>]*aria-label="Lun/)
  // The zone is the box's (BOB_TIMEZONE): no note, as in the demo.
  assert.doesNotMatch(html, /Horas (de|en) /)
})

test('a base without days offers no day set', async () => {
  const html = await pinta({ t: { ...base, zonas: false } })
  assert.doesNotMatch(html, /aria-label="Días"/)
  assert.doesNotMatch(html, /Horas (de|en) /)
})

test('a viewer sees the threshold and cannot change it', async () => {
  const html = await pinta({ puedeEditar: false })
  assert.match(html, /<fieldset disabled=""/)
})

test('the three day sets map to the engine days and back', () => {
  assert.deepEqual(diasDeGrupo('weekdays'), [1, 2, 3, 4, 5])
  assert.deepEqual(diasDeGrupo('weekends'), [6, 7])
  assert.equal(diasDeGrupo('all'), undefined)
  assert.deepEqual(conGrupo({ start: '09:00', end: '11:00', days: [1] }, 'all'), { start: '09:00', end: '11:00' })
  assert.equal(grupoDeVentana({ start: 'a', end: 'b', days: [5, 4, 3, 2, 1] }), 'weekdays')
  assert.equal(grupoDeVentana({ start: 'a', end: 'b', days: [1, 2] }), 'custom')
  assert.equal(grupoDeVentana({ start: 'a', end: 'b' }), 'all')
})

const U = '11111111-1111-4111-8111-111111111111'
const C1 = '22222222-2222-4222-8222-222222222222'
const C2 = '33333333-3333-4333-8333-333333333333'
const contactos = [{ id: C1, type: 'email', label: 'Equipo de Operaciones' }, { id: C2, type: 'sms', label: 'Guardia' }]
const fila = (over: object) => ({
  id: U, threshold_id: U, text_rule_id: null, type: 'alert', name: '', channel_ids: [C1], subject: 'Aviso', message: '',
  trigger_level: null, sustained_for_seconds: null, ...over,
})

async function pintaDe(archivo: string, componente: string, props: object) {
  const mod = await import(pathToFileURL(resolve(archivo)).href)
  return renderToStaticMarkup(createElement(mod[componente], props))
}

test('Responses: the «+ Respuesta» button, one row per response with its contacts and its ×', async () => {
  const html = await pintaDe('app/_tablero/respuestas.tsx', 'Respuestas', {
    lista: [fila({}), fila({ id: C2, type: 'alarm', channel_ids: [C1, C2] })], padre: 'threshold_id', padreId: U,
    puedeEditar: true, contactos, bots: [],
  })
  assert.match(html, /\+ Respuesta/)
  assert.match(html, /<b>alerta<\/b>/); assert.match(html, /<b>alarma<\/b>/)
  assert.match(html, /Equipo de Operaciones/); assert.match(html, /Guardia/)
  assert.equal(html.match(/aria-label="Quitar (alerta|alarma)"/g)?.length, 2)
  // The confirmation lives in the row and opens on the ×: nothing of it until then, and no browser window.
  assert.doesNotMatch(html, /alertdialog/)
})

test('a viewer sees the responses and neither the button nor the ×', async () => {
  const html = await pintaDe('app/_tablero/respuestas.tsx', 'Respuestas', {
    lista: [fila({})], padre: 'threshold_id', padreId: U, puedeEditar: false, contactos, bots: [],
  })
  assert.match(html, /Aviso/)
  assert.doesNotMatch(html, /\+ Respuesta|aria-label="Quitar/)
})

test('the new response form: Enviar a with the company contacts, Asunto, Plantilla del mensaje, Guardar and Cancelar', async () => {
  for (const tipo of ['alert', 'alarm']) {
    const html = await pintaDe('app/_tablero/respuestas.tsx', 'Nueva', { tipo, padre: 'threshold_id', padreId: U, contactos, bots: [], cerrar() {} })
    assert.match(html, /Enviar a:/); assert.match(html, /Asunto/); assert.match(html, /Plantilla del mensaje/)
    assert.equal(html.match(/EMPRESA/g)?.length, 2)
    assert.match(html, /Guardar/); assert.match(html, /Cancelar/)
  }
  const accion = await pintaDe('app/_tablero/respuestas.tsx', 'Nueva', { tipo: 'action', padre: 'threshold_id', padreId: U, contactos, bots: [{ id: U, label: 'Bot Demo', enabled: true }], cerrar() {} })
  assert.match(accion, /AutoBotz/); assert.match(accion, /Bot Demo/); assert.doesNotMatch(accion, /Enviar a:/)
})

test('a new response opens with its row, as in the demo: icon, kind and a × that discards it', async () => {
  const html = await pintaDe('app/_tablero/respuestas.tsx', 'Nueva', { tipo: 'alert', padre: 'threshold_id', padreId: U, contactos, bots: [], cerrar() {} })
  assert.match(html, /⚠<\/span> <b>alerta<\/b>/)
  assert.match(html, /aria-label="Descartar alerta"[^>]*>×</)
  assert.ok(html.indexOf('Descartar alerta') < html.indexOf('Enviar a:'), 'the row comes before the form')
})

test('Content rules: «+ Regla», a card with name, kind and number, its responses and its ×', async () => {
  const html = await pintaDe('app/_tablero/contenido.tsx', 'ReglasDeContenido', {
    tema: 'temas', puedeEditar: true, contactos, bots: [], respuestas: [fila({ id: C2, threshold_id: null, text_rule_id: U })],
    reglas: [{ id: U, metric_id: 'temas', name: 'Quejas', condition: 'ranking', value: '3' }],
  })
  assert.match(html, /Reglas de contenido/); assert.match(html, /\+ Regla/)
  assert.match(html, /value="Quejas"/)
  assert.match(html, /<option value="ranking" selected="">Umbral de posición/)
  for (const k of ['Palabra clave', 'Pico de frecuencia', 'Entrada nueva']) assert.match(html, new RegExp(k))
  assert.match(html, /aria-label="Posición"[^>]*value="3"|value="3"[^>]*aria-label="Posición"/)
  assert.match(html, /\+ Respuesta/)
  assert.match(html, /aria-label="Quitar Quejas"/)
})

test('a new window starts on weekdays, as in the demo; every day where days cannot be stored', () => {
  assert.equal(grupoDeVentana(nuevaVentana(true)), 'weekdays')
  assert.deepEqual(nuevaVentana(true), { start: '09:00', end: '11:00', days: [1, 2, 3, 4, 5] })
  assert.deepEqual(nuevaVentana(false), { start: '09:00', end: '11:00' })
})
