// BOB-50 2.2: who is behind a count. Invented data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quienDe, MAX_USUARIOS } from './tablero-quien.ts'
import type { DrilldownRead } from './drilldown-reader.ts'
import type { ActorCell } from './drilldown.ts'

const A = { id: 'a', name: 'Canal A' }, B = { id: 'b', name: 'Canal B' }
const cell = (actor_id: string, channel_id: string, value: number | null, state: ActorCell['state'] = 'observed'): ActorCell => ({
  actor_id, channel_id, metric: 'resolved', actor_type: 'human', bucket_start: new Date('2026-01-15T10:00:00Z'),
  state, reasons: [], value, provisional: false, liveness_source: 'traffic',
})
const read = (actorType: string, cells: ActorCell[], actors: DrilldownRead['actors']): DrilldownRead => ({
  orgId: 'o', present: true, metric: 'resolved', actorType, selected: [], window: { from: new Date(0), to: new Date(1), channelIds: [] },
  actors, cells, unattributed: [], markers: [], alerts: [],
})
const actor = (id: string, display_name: string | null, identity_rung = 'identified') =>
  ({ id, actor_type: 'human', display_name, display_id: `H-${id}`, identity_rung })

test('an actor adds up its chosen channels and the list goes by volume', () => {
  const r = read('human', [cell('1', 'a', 2), cell('1', 'b', 3), cell('2', 'a', 9), cell('3', 'a', null, 'off_shift'), cell('1', 'z', 50)],
    [actor('1', 'Ana Demo'), actor('2', 'Beto Demo'), actor('3', null)])
  const v = quienDe(r, [A, B], [], 'viewer')
  assert.deepEqual(v.personas.map((p) => [p.nombre, p.total.text]), [['Beto Demo', '9'], ['Ana Demo', '5'], ['H-3', 'Fuera de turno']])
  assert.deepEqual(v.personas[1].canales, ['Canal A', 'Canal B'])
  assert.equal(v.personas[2].fueraDeTurno, true)
})

test('a user is never named: the code, or ANON when not identified; 40 at most', () => {
  const ids = Array.from({ length: MAX_USUARIOS + 2 }, (_, i) => `u${String(i).padStart(2, '0')}`)
  const r = read('user', ids.map((id, i) => cell(id, 'a', i === 0 ? 2 : 1)),
    ids.map((id, i) => actor(id, i === 0 ? 'Persona Demo' : null, i === 0 ? 'identified' : 'ghost')))
  const v = quienDe(r, [A], [], 'viewer')
  assert.doesNotMatch(JSON.stringify(v), /Persona Demo/)
  assert.ok(v.personas.some((p) => p.nombre === 'H-u00' && p.codigo === null))
  assert.ok(v.personas.some((p) => p.nombre === 'ANON' && p.codigo === 'H-u01'))
  assert.equal(v.personas.length, MAX_USUARIOS)
  assert.equal(v.resto, 2)
})

test('an AI agent says how many of its instances are alive, only when BOb knows', () => {
  const r = read('asa', [cell('1', 'a', 1), cell('2', 'a', 1)], [actor('1', 'Bot Demo'), actor('2', 'Bot Dos')])
  const v = quienDe(r, [A], [{ id: '1', instances_live: 2, instances_total: 3 }, { id: '2', instances_live: null, instances_total: null }], 'viewer')
  assert.deepEqual(v.personas.map((p) => p.vivas).sort(), ['2 de 3 vivas', null])
})
