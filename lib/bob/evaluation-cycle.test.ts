// The line «Último ciclo de evaluación» on Alertas and Umbrales. Absent is not
// zero: when nobody has evaluated, the screen says so and never reads as
// «all in order». Pure text here; the read is in alerts-db.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cycleLine, cycleNeverNote } from './evaluation-cycle.ts'

const now = new Date('2026-12-01T10:30:00Z')
const ago = (min: number) => new Date(now.getTime() - min * 60_000)

test('never evaluated says nunca', () => {
  assert.equal(cycleLine({ last: null, now }), 'Último ciclo de evaluación: nunca')
})

test('an evaluation reads as minutes ago', () => {
  assert.equal(cycleLine({ last: ago(7), now }), 'Último ciclo de evaluación: hace 7 min')
  assert.equal(cycleLine({ last: ago(0), now }), 'Último ciclo de evaluación: hace menos de 1 min')
})

test('long ago reads in hours and days', () => {
  assert.equal(cycleLine({ last: ago(180), now }), 'Último ciclo de evaluación: hace 3 h')
  assert.equal(cycleLine({ last: ago(60 * 24 * 2), now }), 'Último ciclo de evaluación: hace 2 d')
})

test('a bucket slightly in the future is not negative', () => {
  assert.equal(cycleLine({ last: ago(-5), now }), 'Último ciclo de evaluación: hace menos de 1 min')
})

test('the never note refuses to read as «all in order»', () => {
  assert.equal(cycleNeverNote({ last: ago(5), now }), null)
  const n = cycleNeverNote({ last: null, now })
  assert.match(n!, /no significa/)
})
