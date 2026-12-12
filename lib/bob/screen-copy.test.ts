// What the three /bob screens say to a viewer and to admin/analyst.
// Henry, 2026-11-27: «oculta la jerga a los viewers para el lunes».
//
// screenText() puts together every word a screen paints, through the same
// functions the pages call (app/bob/*/page.tsx paint nothing else of their
// own), over cells in every state and rows both declared and not.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  audienceFor, declared, formatWindow, interactionsLegend, labelFailuresTitle, paintCell, paintNoProjection,
  paintNoTable, performanceLegend, qualityLegend, readError, rowSource, screenTitle, sentimentTitle,
  showsTechnicalTables, sliceThreeNote, techNote, technicalMeta,
  type Audience, type LegendItem, type Note, type Paint, type Screen,
} from './screen-copy.ts'
import { buildMatrix, type Cell, type Channel } from './matrix.ts'
import { buildInteractions, buildQuality } from './screens.ts'
import type { StateInfo } from './cell-state.ts'

const ORG = '00000000-0000-4000-8000-000000000000'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const FROM = new Date('2026-11-27T10:00:00Z')
const TO = new Date('2026-11-27T11:00:00Z')

const ch = (id: string, capabilities: string[], idle: number | null = null): Channel =>
  ({ id, name: `Canal ${id}`, type: 'chat', lag_seconds: null, idle_bound_seconds: idle, capabilities })

const info = (state: StateInfo['state'], reasons: string[], value: number | null = null): StateInfo =>
  ({ state, reasons, value, provisional: true, coverage: { n: 1, m: 2, excluded: [{ channel_id: 'b', state, reasons }] } })

// A cell in every way the screens can paint one.
const CELLS: Cell[] = [
  { kind: 'no_row' },
  { kind: 'zero', rows: 2, open: 1 },
  { kind: 'value', value: 7, rows: 3, open: 2, pct: 0.5 },
  { kind: 'no_row', state: info('not_applicable', ['actor_not_present']) },
  { kind: 'no_row', state: info('not_configured', ['capability_not_declared:resolution', 'idle_bound_not_declared']) },
  { kind: 'no_row', state: info('not_configured', ['source_key_unset', 'mix_not_declared']) },
  { kind: 'no_row', state: info('pending', ['not_sealed', 'lag_not_declared']) },
  { kind: 'no_row', state: info('not_observed', ['no_liveness', 'telemetry_not_started']) },
  { kind: 'no_row', state: { ...info('observed', ['actor_not_present'], 0), provisional: false } },
  { kind: 'value', value: 4, rows: 1, open: 0, pct: 1, state: info('observed', ['none_observed']) },
]

const paintText = (p: Paint) => [p.text, p.title, p.label, p.open, p.share]
const noteText = (n: Note | null) => (n ? [n.text] : [])
const legendText = (items: LegendItem[] | null) => (items ?? []).flatMap((i) => [i.sample?.text, i.text])

// Every word of one screen, for one audience.
function screenText(screen: Screen, a: Audience, channels: Channel[]): string[] {
  const out: (string | undefined)[] = [screenTitle(screen, a)]
  out.push(...(a === 'viewer'
    ? [formatWindow(FROM, TO, 'UTC')]
    : technicalMeta({ from: FROM, to: TO }, { orgId: screen === 'performance' ? ORG : undefined, watermark: TO })
      .flatMap((m) => [m.label, m.value])))
  for (const c of CELLS) {
    out.push(...paintText(paintCell(c, a)), ...paintText(paintCell(c, a, { unit: ' resp.' })))
    out.push(...paintText(paintCell(c, a, { pct: true, format: (v) => `${v} s` })))
  }
  const err = readError(screen, a, 'BOB_ORG_ID no es un uuid; proj_metric_counts no existe')
  out.push(err.label, err.message)
  out.push(...legendText(sliceThreeNote(a, true)), ...legendText(sliceThreeNote(a, false)))
  const n = channels.length
  if (screen === 'performance') {
    const m = buildMatrix([], [], channels)
    for (const r of [...m.rows, ...m.labelFailures]) out.push(...noteText(rowSource(r, a, n)))
    out.push(...paintText(paintNoTable(a)), labelFailuresTitle(a), ...legendText(performanceLegend(a, true)))
    if (showsTechnicalTables(a)) out.push('Canales seleccionados', 'lag_seconds', 'idle_bound_seconds', 'Capacidades', 'proj_durations')
  }
  if (screen === 'interactions') {
    const s = buildInteractions([], channels)
    out.push(...noteText(techNote(s.sessions.note, a)), ...paintText(paintNoProjection(s.sessions, a)))
    out.push(...noteText(techNote('proj_durations · interaction_duration (sum_ms / n)', a)))
    out.push(...noteText(declared('capacidad resolution', s.durationDeclaredBy, a, n)))
    out.push(...noteText(techNote('n de interaction_duration', a)), ...legendText(interactionsLegend(a, true)))
  }
  if (screen === 'quality') {
    const s = buildQuality([], [], channels)
    out.push(...noteText(techNote(s.nps.note, a)), ...paintText(paintNoProjection(s.nps, a)))
    out.push(sentimentTitle(a), labelFailuresTitle(a), ...legendText(qualityLegend(a, true)))
    for (const p of [s.orga, s.meca]) {
      out.push(...noteText(declared(p.source === 'orga' ? 'orga_conversation' : 'meca_rum', p.declaredBy, a, n)))
    }
  }
  return out.filter((x): x is string => typeof x === 'string')
}

const SCREENS: Screen[] = ['performance', 'interactions', 'quality']
// No channel declares anything, then one that declares everything: both the
// red warnings and the gray "declared by" lines are painted.
const SELECTIONS = [[ch('a', [])], [ch('a', ['resolution', 'orga_conversation', 'meca_rum', 'response_time', 'hallucination'], 1800), ch('b', [])]]
const JARGON: [string, RegExp][] = [
  ['un uuid', UUID], ['proj_', /proj_/i], ['watermark', /watermark/i], ['capacidad', /capacidad/i],
  ['contrato', /contrato/i], ['Slice', /slice/i], ['bob_', /bob_/i], ['_seconds', /_seconds/i],
  ['sin fila', /sin fila/i], ['bucket', /bucket/i], ['proyecci', /proyecci/i], ['source_key', /source_key/i],
]

test('a viewer reads no uuid, table, capability, contract, watermark or Slice on any screen', () => {
  for (const screen of SCREENS) {
    for (const channels of SELECTIONS) {
      const text = screenText(screen, 'viewer', channels).join('\n')
      for (const [name, re] of JARGON) assert.doesNotMatch(text, re, `${screen}: ${name} visible to a viewer`)
    }
  }
})

test('admin and analyst still read the technical version', () => {
  for (const role of ['admin', 'analyst']) {
    const a = audienceFor(role)
    assert.equal(a, 'technical')
    const perf = SELECTIONS.flatMap((c) => screenText('performance', a, c)).join('\n')
    assert.match(perf, UUID)
    for (const re of [/proj_metric_counts/, /watermark/, /capacidad resolution/, /el contrato no nombra capacidad/, /Slice 3/, /sin fila/]) {
      assert.match(perf, re)
    }
    assert.match(SELECTIONS.flatMap((c) => screenText('interactions', a, c)).join('\n'), /proj_durations · interaction_duration/)
    assert.match(SELECTIONS.flatMap((c) => screenText('quality', a, c)).join('\n'), /proj_sentiment/)
    assert.ok(showsTechnicalTables(a))
  }
})

test('only admin and analyst are technical; viewer, no role and unknown roles read as viewer', () => {
  assert.equal(audienceFor('viewer'), 'viewer')
  for (const r of [null, undefined, '', 'demo', 'service', 'Admin']) assert.equal(audienceFor(r), 'viewer', String(r))
  assert.equal(showsTechnicalTables('viewer'), false)
})

test('the viewer warning is short and says whether one channel or several', () => {
  const m = buildMatrix([], [], [ch('a', [])])
  const resolved = m.rows.find((r) => r.spec.id === 'resolved')!
  assert.deepEqual(rowSource(resolved, 'viewer', 1), { tone: 'notMeasured', text: 'No se mide en este canal' })
  assert.deepEqual(rowSource(resolved, 'viewer', 3), { tone: 'notMeasured', text: 'No se mide en estos canales' })
  // Abandonados needs an idle bound, not a capability. Henry, 2026-12-08
  // (BOB-20, decision 4): its note is gray while no idle bound exists; the
  // bound itself is another decision. Admin and analyst keep the red cause.
  const abandoned = m.rows.find((r) => r.spec.id === 'abandoned')!
  assert.deepEqual(rowSource(abandoned, 'viewer', 3), { tone: 'notMeasured', text: 'No se mide en estos canales' })
  assert.deepEqual(rowSource(abandoned, 'viewer', 1), { tone: 'notMeasured', text: 'No se mide en este canal' })
  assert.equal(rowSource(abandoned, 'technical', 1)?.tone, 'notConfigured')
  assert.match(rowSource(abandoned, 'technical', 1)?.text ?? '', /idle_bound_seconds/)
  assert.equal(rowSource(m.rows.find((r) => r.spec.id === 'escalations')!, 'viewer', 1), null)
})

test('only the words change: the viewer keeps every figure, zero and provisional mark', () => {
  for (const c of CELLS) {
    const v = paintCell(c, 'viewer', { unit: ' resp.' })
    const t = paintCell(c, 'technical', { unit: ' resp.' })
    // One tone differs: a figure only undeclared capabilities keep out is red
    // for admin and analyst, gray for the viewer.
    if (v.tone === 'notMeasured') assert.equal(t.tone, 'notConfigured')
    else assert.equal(v.tone, t.tone)
    assert.equal(Boolean(v.open), Boolean(t.open))
    if (t.tone === 'value' || t.tone === 'zero') assert.equal(v.text, t.text)
  }
  // No row is never a zero, for the viewer too.
  assert.equal(paintCell({ kind: 'no_row' }, 'viewer').text, '—')
})

test('the window reads as a date and time, not as ISO instants', () => {
  const s = formatWindow(FROM, TO, 'UTC')
  assert.doesNotMatch(s, /T\d\d:|Z\b|\.000/)
  assert.match(s, /10:00/)
  assert.match(s, /11:00/)
  assert.match(formatWindow(FROM, TO, 'America/Bogota'), /5:00/)
})

test('each viewer word has one meaning', () => {
  const v = (c: Cell) => paintCell(c, 'viewer').text
  assert.equal(v({ kind: 'no_row' }), '—')
  assert.equal(v({ kind: 'no_row', state: info('not_observed', ['no_liveness']) }), '—')
  assert.equal(v({ kind: 'no_row', state: info('not_configured', ['source_key_unset']) }), 'No activo')
  assert.equal(v({ kind: 'no_row', state: info('not_configured', ['capability_not_declared:coherence']) }), 'No se mide aquí')
  assert.equal(v({ kind: 'no_row', state: info('pending', ['not_sealed']) }), 'Pendiente')
  assert.equal(paintNoProjection({ kind: 'not_projection', note: 'x' }, 'viewer').text, 'No disponible')
  // «Pendiente» is named only where Slice 3 states are read.
  const has = (items: LegendItem[] | null, w: string) => (items ?? []).some((i) => i.sample?.text === w)
  assert.equal(has(interactionsLegend('viewer', false), 'Pendiente'), false)
  assert.equal(has(interactionsLegend('viewer', true), 'Pendiente'), true)
  for (const legend of [performanceLegend('viewer', true), qualityLegend('viewer', true), interactionsLegend('viewer', true)]) {
    const words = legend!.flatMap((i) => (i.sample ? [i.sample.text] : []))
    assert.equal(new Set(words).size, words.length)
    assert.doesNotMatch(legend!.map((i) => i.text).join(' '), /sin datos/i)
  }
})

// Henry, 2026-12-01: a figure none of the chosen channels measures is not an
// alert (a phone line and WhatsApp, no AI agent). The viewer reads it gray and
// quiet; admin and analyst keep the red and the reason. Only when every reason
// is an undeclared capability: a real fault (no telemetry, no source key, a
// missing idle bound) stays «No activo» in red.
const nc = (reasons: string[]): Cell => ({ kind: 'no_row', state: info('not_configured', reasons) })
const NOT_MEASURED: Paint = { tone: 'notMeasured', text: 'No se mide aquí' }
const INACTIVE: Paint = { tone: 'notConfigured', text: 'No activo' }

test('a viewer reads «No se mide aquí» in gray only when every reason is an undeclared capability', () => {
  assert.deepEqual(paintCell(nc(['capability_not_declared:hallucination']), 'viewer'), NOT_MEASURED)
  assert.deepEqual(paintCell(nc(['capability_not_declared:coherence', 'capability_not_declared:hallucination']), 'viewer'), NOT_MEASURED)
  const t = paintCell(nc(['capability_not_declared:hallucination']), 'technical')
  assert.equal(t.tone, 'notConfigured')
  assert.match(t.text, /alucinación/)
})

test('a real fault stays «No activo» in red for the viewer, alone or mixed with an undeclared capability', () => {
  for (const reasons of [
    ['telemetry_not_started'], ['source_key_unset'], ['idle_bound_not_declared'], ['mix_not_declared'],
    ['no_definition:D-15'], ['no_ground_truth'], [],
    ['capability_not_declared:resolution', 'telemetry_not_started'],
    ['source_key_unset', 'capability_not_declared:hallucination'],
  ]) {
    assert.deepEqual(paintCell(nc(reasons), 'viewer'), INACTIVE, reasons.join(','))
  }
})

test('the viewer note under a row or a panel is gray when a capability is undeclared', () => {
  assert.deepEqual(declared('capacidad resolution', [], 'viewer', 2), { tone: 'notMeasured', text: 'No se mide en estos canales' })
  assert.deepEqual(declared('capacidad resolution', [], 'viewer', 1), { tone: 'notMeasured', text: 'No se mide en este canal' })
  // Admin and analyst keep the red warning.
  assert.equal(declared('capacidad resolution', [], 'technical', 2)?.tone, 'notConfigured')
  const m = buildMatrix([], [], [ch('a', [])])
  assert.equal(rowSource(m.rows.find((r) => r.spec.id === 'resolved')!, 'technical', 1)?.tone, 'notConfigured')
})

test('the viewer legend keeps «No activo» in red and adds «No se mide aquí» in gray', () => {
  for (const legend of [performanceLegend('viewer', true), qualityLegend('viewer', true), interactionsLegend('viewer', true)]) {
    const gray = legend!.find((i) => i.sample?.text === 'No se mide aquí')
    assert.deepEqual(gray?.sample, { tone: 'notMeasured', text: 'No se mide aquí' })
    assert.match(gray!.text, /canales elegidos/)
    const red = legend!.find((i) => i.sample?.text === 'No activo')
    assert.deepEqual(red?.sample, { tone: 'notConfigured', text: 'No activo' })
    assert.equal(red!.text, 'la medición no está activada en los canales elegidos')
  }
})

test('the gray notes go through rowSource and declared(): no undeclared capability alone paints a viewer note red', () => {
  const tones: string[] = []
  for (const channels of [[ch('a', [], 60)], [ch('a', [], 60), ch('b', [], 60)]]) {
    const m = buildMatrix([], [], channels)
    for (const r of [...m.rows, ...m.labelFailures]) {
      const n = rowSource(r, 'viewer', channels.length)
      if (n) tones.push(n.tone)
    }
    for (const what of ['capacidad resolution', 'orga_conversation', 'meca_rum']) {
      tones.push(declared(what, [], 'viewer', channels.length)!.tone)
    }
  }
  assert.ok(tones.length > 0)
  assert.deepEqual([...new Set(tones)], ['notMeasured'])
})

test('Derivaciones and Desambiguación name the capability the engine declares, not "no capability"', () => {
  const m = buildMatrix([], [], [ch('a', [])])
  const line = (id: string) => rowSource(m.rows.find((r) => r.spec.id === id)!, 'technical', 1)?.text ?? ''
  assert.match(line('escalations'), /proj_metric_counts\.escalations · capacidad escalation/)
  assert.match(line('disambiguation'), /proj_metric_counts\.disambiguation · capacidad disambiguation/)
  for (const id of ['escalations', 'disambiguation']) assert.doesNotMatch(line(id), /no nombra capacidad/)
  // The queue row is outside this card: it keeps the old wording.
  assert.match(line('abandoned_in_queue'), /el contrato no nombra capacidad/)
  // A viewer still reads nothing technical on these rows.
  for (const id of ['escalations', 'disambiguation']) {
    assert.equal(rowSource(m.rows.find((r) => r.spec.id === id)!, 'viewer', 1), null)
  }
})
