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
  zonas: true, zona: 'UTC', cooldown: null, escalation: null, dwell: null,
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
  assert.match(html, /Horas de UTC/)
})

test('a base without days offers no day set', async () => {
  const html = await pinta({ t: { ...base, zonas: false } })
  assert.doesNotMatch(html, /aria-label="Días"/)
  assert.match(html, /Horas en UTC/)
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

test('a new window starts on weekdays, as in the demo; every day where days cannot be stored', () => {
  assert.equal(grupoDeVentana(nuevaVentana(true)), 'weekdays')
  assert.deepEqual(nuevaVentana(true), { start: '09:00', end: '11:00', days: [1, 2, 3, 4, 5] })
  assert.deepEqual(nuevaVentana(false), { start: '09:00', end: '11:00' })
})
