// Slice 4 on the web (BOb-engine docs/slice-4-sentiment.md §3 to §5, §13):
// how the panel and the rollup are painted. Pure: the rows here are the shape
// bob_sentiment_panel and bob_sentiment_rollup return, the figures invented.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blendPartialText, failureCells, parseWeight, sourceView, weightLine, weightRefusal, PANEL_COLUMNS, ROLLUP_COLUMNS,
  type SentimentCounts, type SourceRow,
} from './sentiment.ts'

const none: SentimentCounts = { s0: null, s1: null, s2: null, s3: null, s4: null }
const counts = (c: number[]): SentimentCounts => ({ s0: c[0], s1: c[1], s2: c[2], s3: c[3], s4: c[4] })
const row = (over: Partial<SourceRow>): SourceRow => ({
  source: 'orga', state: 'observed', reasons: [], provisional: false,
  counts: counts([5, 0, 3, 0, 0]), labelled: 8, shares: none, ...over,
})

// ── The distribution: counts from the base, shares taken here (PR-1) ────────

test('an observed source with readings: each state its count and its share of the labelled turns', () => {
  const v = sourceView(row({}), 'technical')
  assert.equal(v.kind, 'distribution')
  if (v.kind !== 'distribution') return
  assert.deepEqual(v.items.map((i) => [i.state, i.count, i.share]), [
    ['s0', 5, 5 / 8], ['s1', 0, 0], ['s2', 3, 3 / 8], ['s3', 0, 0], ['s4', 0, 0],
  ])
})

test('observed with labelled = 0 has no shares: «no readings», not five zeros (§4)', () => {
  const v = sourceView(row({ counts: counts([0, 0, 0, 0, 0]), labelled: 0, reasons: ['none_observed'] }), 'viewer')
  assert.equal(v.kind, 'no_readings')
  if (v.kind !== 'no_readings') return
  assert.equal(v.paint.text, 'Sin lecturas')
  assert.doesNotMatch(v.paint.text, /0/)
})

test('absent is not zero: a source that is not observed has no figure, whatever the base sent', () => {
  for (const state of ['not_observed', 'not_configured', 'pending', 'not_applicable'] as const) {
    const v = sourceView(row({ state, reasons: ['no_liveness'], counts: none, labelled: null }), 'viewer')
    assert.equal(v.kind, 'absent', state)
    if (v.kind === 'absent') assert.notEqual(v.paint.text, '0', state)
  }
  // Even a row that carries counts is not painted as a figure when it is not observed.
  assert.equal(sourceView(row({ state: 'not_observed', reasons: ['no_liveness'] }), 'technical').kind, 'absent')
})

test('FR-35: MECA without meca_rum reads «No se mide aquí» in gray to a viewer and names the capability to admin', () => {
  // Henry, 2026-12-08 (BOB-20, decision 4): the gray of #86. Absent is not zero.
  const meca = row({ source: 'meca', state: 'not_configured', reasons: ['capability_not_declared:meca_rum'], counts: none, labelled: null })
  const viewer = sourceView(meca, 'viewer')
  const tech = sourceView(meca, 'technical')
  assert.equal(viewer.kind, 'absent')
  assert.equal(tech.kind, 'absent')
  if (viewer.kind !== 'absent' || tech.kind !== 'absent') return
  assert.equal(viewer.paint.tone, 'notMeasured')
  assert.equal(viewer.paint.text, 'No se mide aquí')
  assert.doesNotMatch(`${viewer.paint.text} ${viewer.paint.title ?? ''}`, /meca_rum|RUM|capacidad/i)
  assert.equal(tech.paint.tone, 'notConfigured')
  assert.match(tech.paint.text, /RUM \(MECA\)/)
})

test('a real fault stays «No activo» in red for the viewer, alone or beside an undeclared capability', () => {
  for (const reasons of [
    ['source_key_unset'], ['telemetry_not_started'], ['sentiment_switch_off'],
    ['capability_not_declared:orga_conversation', 'source_key_unset'],
  ]) {
    const v = sourceView(row({ state: 'not_configured', reasons, counts: none, labelled: null }), 'viewer')
    assert.equal(v.kind === 'absent' && v.paint.tone, 'notConfigured', reasons.join(','))
    assert.equal(v.kind === 'absent' && v.paint.text, 'No activo', reasons.join(','))
  }
})

test('the blend missing a source no channel measures is gray too; missing one with a fault stays red', () => {
  const blended = row({ source: 'blended', state: 'not_configured', reasons: ['blend_source_absent:meca'], counts: none, labelled: null, shares: none })
  const mecaUndeclared = row({ source: 'meca', state: 'not_configured', reasons: ['capability_not_declared:meca_rum'], counts: none, labelled: null })
  const mecaFault = row({ source: 'meca', state: 'not_configured', reasons: ['source_key_unset'], counts: none, labelled: null })
  const gray = sourceView(blended, 'viewer', [row({}), mecaUndeclared, blended])
  assert.equal(gray.kind === 'absent' && gray.paint.tone, 'notMeasured')
  const red = sourceView(blended, 'viewer', [row({}), mecaFault, blended])
  assert.equal(red.kind === 'absent' && red.paint.tone, 'notConfigured')
  // Without its siblings the blend cannot tell why a source is missing: red.
  const alone = sourceView(blended, 'viewer')
  assert.equal(alone.kind === 'absent' && alone.paint.tone, 'notConfigured')
  // Admin keeps the cause either way.
  const tech = sourceView(blended, 'technical', [row({}), mecaUndeclared, blended])
  assert.equal(tech.kind === 'absent' && tech.paint.tone, 'notConfigured')
})

test('not observed reads «—», pending reads «Pendiente»', () => {
  const nob = sourceView(row({ state: 'not_observed', reasons: ['no_liveness'], counts: none, labelled: null }), 'viewer')
  const pen = sourceView(row({ state: 'pending', reasons: ['not_sealed'], counts: none, labelled: null }), 'viewer')
  assert.equal(nob.kind === 'absent' && nob.paint.text, '—')
  assert.equal(pen.kind === 'absent' && pen.paint.text, 'Pendiente')
})

test('a provisional distribution is marked, and an accounting gap is said, never renormalised', () => {
  const v = sourceView(row({ provisional: true, reasons: ['accounting_gap'] }), 'technical')
  assert.equal(v.kind, 'distribution')
  if (v.kind !== 'distribution') return
  assert.ok(v.provisional)
  assert.match(v.gap ?? '', /no cuadran/)
  // the shares are still count / labelled: nothing moved to close the gap
  assert.equal(v.items[0].share, 5 / 8)
})

test('the blended row carries the base\'s shares and no counts; without both sources it has no figure', () => {
  const ok = sourceView(row({ source: 'blended', counts: none, labelled: null, shares: { s0: 0.5, s1: 0.1, s2: 0.2, s3: 0.1, s4: 0.1 } }), 'technical')
  assert.equal(ok.kind, 'distribution')
  if (ok.kind === 'distribution') {
    assert.deepEqual(ok.items.map((i) => [i.count, i.share]), [[null, 0.5], [null, 0.1], [null, 0.2], [null, 0.1], [null, 0.1]])
  }
  const missing = sourceView(row({
    source: 'blended', state: 'not_configured', reasons: ['blend_source_absent:meca'], counts: none, labelled: null, shares: none,
  }), 'technical')
  assert.equal(missing.kind, 'absent')
  if (missing.kind === 'absent') assert.match(missing.paint.text, /MECA/)
})

// ── Label failures beside the distribution (§5) ─────────────────────────────

test('the failure counts: a NULL is «—», a 0 is 0, and the denominator is the customer turns', () => {
  const cells = failureCells({ abstained: 0, classifier_down: null, label_missing: 2, customer_turns: 10 }, 'viewer')
  assert.deepEqual(cells.map((c) => [c.label, c.text]), [
    ['Abstenciones', '0'], ['Clasificador caído', '—'], ['Etiqueta perdida', '2'], ['Turnos del cliente', '10'],
  ])
})

// ── The mechanical weight (U1): NULL is no blend, 0 is a weight ─────────────

test('the weight form: blank is NULL (no blend), 0 is a weight, a comma is a decimal point', () => {
  assert.deepEqual(parseWeight({ weight: '' }), { ok: true, value: null })
  assert.deepEqual(parseWeight({ weight: '0' }), { ok: true, value: 0 })
  assert.deepEqual(parseWeight({ weight: '0,25' }), { ok: true, value: 0.25 })
  assert.deepEqual(parseWeight({ weight: ' 1 ' }), { ok: true, value: 1 })
  assert.equal(parseWeight({ weight: 'mucho' }).ok, false)
  assert.equal(parseWeight(null).ok, false)
  assert.equal(parseWeight({}).ok, false)
  // the range is the base's CHECK: the form does not repeat it
  assert.deepEqual(parseWeight({ weight: '1.5' }), { ok: true, value: 1.5 })
})

test('the weight form: a value that is not a number says so; a missing one says it is missing', () => {
  for (const weight of [true, false, {}, [], { x: 1 }]) {
    assert.deepEqual(parseWeight({ weight }), { ok: false, error: 'El peso tiene que ser un número.' }, JSON.stringify(weight))
  }
  assert.deepEqual(parseWeight({}), { ok: false, error: 'Falta el peso.' })
})

test('the weight form: a thousands separator is refused, not read as a decimal', () => {
  for (const t of ['1,000', '12,500', '1,000,000', '-1,000']) assert.equal(parseWeight({ weight: t }).ok, false, t)
  assert.deepEqual(parseWeight({ weight: '0,250' }), { ok: true, value: 0.25 })
  assert.deepEqual(parseWeight({ weight: '1,5' }), { ok: true, value: 1.5 })
  assert.deepEqual(parseWeight({ weight: '1.000' }), { ok: true, value: 1 })
})

test('the base\'s refusal of the range is said in plain words, without the constraint\'s name', () => {
  const pgErr = Object.assign(new Error('new row for relation "sentiment_config" violates check constraint "sentiment_config_mechanical_weight_check"'),
    { code: '23514', constraint: 'sentiment_config_mechanical_weight_check' })
  assert.deepEqual(weightRefusal(pgErr), { status: 422, error: 'El peso tiene que estar entre 0 y 1, o en blanco.' })
  // any other refusal is not this one
  assert.equal(weightRefusal(Object.assign(new Error('x'), { code: '23514', constraint: 'threshold_configs_cooldown_floor' })), null)
  assert.equal(weightRefusal(new Error('boom')), null)
  assert.equal(weightRefusal(null), null)
})

test('the weight line: NULL says the sources are shown apart; 0 is all ORGA, not «no weight»', () => {
  assert.match(weightLine(null, 'viewer'), /por separado/)
  assert.match(weightLine(0, 'viewer'), /ORGA 100 %/)
  assert.doesNotMatch(weightLine(0, 'viewer'), /por separado/)
  assert.match(weightLine(0.25, 'technical'), /0\.25/)
  assert.match(weightLine(0.25, 'technical'), /MECA 25 %/)
})

test('blend_partial names the channels left out of the blend', () => {
  const channels = [{ id: 'c1', name: 'Canal Uno' }, { id: 'c2', name: 'Canal Dos' }]
  assert.equal(blendPartialText(null, channels), null)
  assert.equal(blendPartialText([], channels), null)
  assert.match(blendPartialText(['c2'], channels) ?? '', /Canal Dos/)
  assert.doesNotMatch(blendPartialText(['c2'], channels) ?? '', /Canal Uno/)
})

// ── No sixth state (§5, test 12): the reader knows only s0 to s4 ────────────

test('the columns the reader names have five states and no sixth', () => {
  for (const cols of [PANEL_COLUMNS, ROLLUP_COLUMNS]) {
    const states = new Set(cols.map((c) => /^(?:closing_)?(s\d+)_/.exec(c)?.[1]).filter(Boolean))
    assert.deepEqual([...states].sort(), ['s0', 's1', 's2', 's3', 's4'])
  }
})
