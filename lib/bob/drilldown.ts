// Slice 7 (BOb-engine, docs/slice-7-drilldowns.md): channel -> actor -> bucket.
//
// The database resolves every cell (bob_actor_cell_state, bob_actor_unattributed,
// bob_cell_detail, bob_cell_alerts, bob_cell_markers); this file groups what it
// returns and paints it, in the vocabulary of the matrix cell. Pure: no
// database, no React. Two rules it keeps:
//   - a figure is printed only for an `observed` cell; every other state prints
//     its own word or the em dash, whatever `value` carries (contract §5);
//   - what the database did not say is not invented: the total of an actor is the
//     sum of its observed buckets (no observed bucket, no total), the remainder
//     of a channel is the sum of the rows the function returned (no rows, none),
//     and the actors' states are tallied, never collapsed into a new state.
import { STATE_LABEL, reasonSummary, type CellStateName } from './cell-state.ts'
import type { Cell, ActorType } from './matrix.ts'
import { MATRIX_ROWS } from './matrix.ts'
import { VIEWER_PROVISIONAL, VIEWER_WORD, paintCell, viewerNotConfigured, type Audience, type Paint } from './screen-copy.ts'

// Slice 3's five states plus off_shift (a human not on shift, Slice 3 §2).
export type ActorStateName = CellStateName | 'off_shift'

export const ACTOR_STATE_LABEL: Record<ActorStateName, string> = { ...STATE_LABEL, off_shift: 'Fuera de turno' }

// 'traffic': the actor has a row. 'shift': a zero derived from the shift (§2).
// Anything else is the channel cell's own source.
export type LivenessSource = string | null

// One row of bob.bob_actor_cell_state.
export type ActorCell = {
  actor_id: string
  channel_id: string
  metric: string
  actor_type: string
  bucket_start: Date
  state: ActorStateName
  reasons: string[]
  value: number | null
  provisional: boolean
  liveness_source: LivenessSource
}

// One row of bob.bob_actor_unattributed: the channel cell minus its actors.
export type Unattributed = {
  channel_id: string
  metric: string
  actor_type: string
  bucket_start: Date
  reasons: string[]
  value: number
  provisional: boolean
}

// One row of bob.bob_cell_markers (D-33, option (a)).
export type Marker = {
  channel_id: string
  metric: string
  actor_type: string | null
  bucket_start: Date
  rebuilt_at: Date | null
  unvouched: boolean
}

export const ACTOR_TYPES: readonly ActorType[] = ['user', 'asa', 'human', 'arep']

export function metricLabel(metric: string): string {
  return MATRIX_ROWS.find((r) => r.metric === metric)?.label ?? metric
}

// ── One cell ─────────────────────────────────────────────────────────────────

const noCoverage = { n: 0, m: 1, excluded: [] }

// The painting of one bucket of one actor. Delegates to the matrix cell's own
// painting, so the vocabulary is the same ("no configurado", "no observado"...).
export function paintActorCell(c: Pick<ActorCell, 'state' | 'reasons' | 'value' | 'provisional' | 'liveness_source'>, a: Audience): Paint {
  if (c.state === 'off_shift') {
    return {
      tone: 'noRow', text: ACTOR_STATE_LABEL.off_shift,
      title: a === 'technical' ? stateTitleOf(c) : 'No estaba de turno.',
    }
  }
  if (c.state === 'observed' && c.value !== null) {
    const derived = c.liveness_source === 'shift'
    const cell: Cell = {
      kind: c.value === 0 ? 'zero' : 'value', value: c.value, rows: 1, open: c.provisional ? 1 : 0, pct: null,
    } as Cell
    const p = paintCell(cell, a)
    if (a === 'technical') {
      p.title = [derived ? 'Cero derivado: el agente estaba de turno y el canal observó el bucket.' : null,
        c.reasons.length ? reasonSummary(c.reasons) : null].filter(Boolean).join('\n') || p.title
    } else if (derived) {
      p.title = 'Estaba de turno y no hubo eventos.'
    }
    return p
  }
  // Every other state: the matrix cell's own words. The value is dropped, so a
  // 0 that rides along with a state that is not observed cannot be printed.
  const cell: Cell = {
    kind: 'no_row',
    state: { state: c.state === 'observed' ? 'not_observed' : c.state, reasons: c.reasons, provisional: c.provisional, coverage: noCoverage, value: null },
  }
  return paintCell(cell, a)
}

function stateTitleOf(c: Pick<ActorCell, 'state' | 'reasons' | 'provisional'>): string {
  return [ACTOR_STATE_LABEL[c.state], ...c.reasons.map((r) => reasonSummary([r]))].join('\n')
}

// ── One actor over the window ────────────────────────────────────────────────

export type ActorSummary = {
  actor_id: string
  channel_id: string
  // Sum of the observed buckets; null when none was observed.
  total: number | null
  // Buckets per state, as the database resolved them.
  tally: Partial<Record<ActorStateName, number>>
  provisional: boolean
  derivedZeros: number
  // Every reason of the not_configured buckets, once each.
  notConfiguredReasons: string[]
}

export function summarizeActors(cells: ActorCell[]): ActorSummary[] {
  const by = new Map<string, ActorSummary>()
  for (const c of cells) {
    const key = `${c.actor_id}|${c.channel_id}`
    let s = by.get(key)
    if (!s) {
      s = { actor_id: c.actor_id, channel_id: c.channel_id, total: null, tally: {}, provisional: false, derivedZeros: 0, notConfiguredReasons: [] }
      by.set(key, s)
    }
    s.tally[c.state] = (s.tally[c.state] ?? 0) + 1
    if (c.state === 'not_configured') {
      for (const r of c.reasons) if (!s.notConfiguredReasons.includes(r)) s.notConfiguredReasons.push(r)
    }
    if (c.state === 'observed' && c.value !== null) {
      s.total = (s.total ?? 0) + c.value
      if (c.provisional) s.provisional = true
      if (c.liveness_source === 'shift') s.derivedZeros += 1
    }
  }
  return [...by.values()]
}

const TALLY_ORDER: ActorStateName[] = ['observed', 'off_shift', 'pending', 'not_observed', 'not_configured', 'not_applicable']
const TALLY_PHRASE: Record<ActorStateName, (n: number) => string> = {
  observed: (n) => `${n} observado${n === 1 ? '' : 's'}`,
  off_shift: (n) => `${n} fuera de turno`,
  pending: (n) => `${n} pendiente${n === 1 ? '' : 's'}`,
  not_observed: (n) => `${n} no observado${n === 1 ? '' : 's'}`,
  not_configured: (n) => `${n} no configurado${n === 1 ? '' : 's'}`,
  not_applicable: (n) => `${n} no aplica`,
}

export function tallyText(s: ActorSummary): string {
  return TALLY_ORDER.filter((k) => s.tally[k]).map((k) => TALLY_PHRASE[k](s.tally[k]!)).join(' · ')
}

export function paintActorTotal(s: ActorSummary, a: Audience): Paint {
  const tech = a === 'technical'
  const title = tech ? `${tallyText(s)}${s.derivedZeros ? `\n${s.derivedZeros} cero(s) derivado(s) del turno` : ''}` : undefined
  const open = s.provisional ? (tech ? 'incluye buckets sin sellar' : VIEWER_PROVISIONAL) : undefined
  if (s.total !== null) {
    return { tone: s.total === 0 ? 'zero' : 'value', text: String(s.total), title, open }
  }
  // No observed bucket: no total. One state for all of them is that state; a
  // mix is the em dash, with the tally for those who want it.
  const states = Object.keys(s.tally) as ActorStateName[]
  if (states.length === 1) {
    const only = states[0]
    if (only === 'off_shift') return { tone: 'noRow', text: ACTOR_STATE_LABEL.off_shift, title }
    if (only === 'not_configured') {
      return tech ? { tone: 'notConfigured', text: ACTOR_STATE_LABEL.not_configured, title }
        : viewerNotConfigured(s.notConfiguredReasons)
    }
    if (only === 'pending') return { tone: 'noRow', text: ACTOR_STATE_LABEL.pending, title }
    if (only === 'not_applicable') return { tone: 'empty', text: '', title }
  }
  return { tone: 'noRow', text: tech ? '—' : VIEWER_WORD.none, title }
}

// ── The remainder of a channel ───────────────────────────────────────────────

export type Remainder = {
  // Events the channel cell counted that no actor claims: the sum of the
  // positive rows. null when the function returned none.
  unattributed: number | null
  // The actors added up to more than the channel: the negative figure as the
  // database wrote it, never clamped and never netted against the other.
  exceeds: number | null
  provisional: boolean
}

export function remainderOf(rows: Unattributed[], channelId: string): Remainder {
  const mine = rows.filter((r) => r.channel_id === channelId)
  const sum = (f: (r: Unattributed) => boolean) => {
    const sel = mine.filter(f)
    return sel.length ? sel.reduce((s, r) => s + r.value, 0) : null
  }
  return {
    unattributed: sum((r) => r.reasons.includes('unattributed')),
    exceeds: sum((r) => r.reasons.includes('actor_sum_exceeds_channel')),
    provisional: mine.some((r) => r.provisional),
  }
}

// The line under the actors (§4): «3 no atribuidos a un agente». Nothing when
// the database returned no remainder.
export function remainderLines(r: Remainder, a: Audience): string[] {
  const out: string[] = []
  if (r.unattributed !== null) {
    out.push(a === 'technical' ? `${r.unattributed} no atribuidos a un agente` : `${r.unattributed} sin atribuir a un agente`)
  }
  if (r.exceeds !== null) {
    const n = Math.abs(r.exceeds)
    out.push(a === 'technical'
      ? `los actores suman ${n} más que el canal (actor_sum_exceeds_channel: ${r.exceeds})`
      : `Las cifras por agente suman ${n} más que el total del canal.`)
  }
  return out
}

// ── D-33 ─────────────────────────────────────────────────────────────────────

export function markerOf(markers: Marker[], channelId: string, bucket: Date): Marker | undefined {
  return markers.find((m) => m.channel_id === channelId && m.bucket_start.getTime() === bucket.getTime())
}

// "14:35". Without a time zone it is the runtime's own (the browser's).
export function hourText(at: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(at)
}

// A bucket or an instant, in full, for a tooltip or a technical line.
export function instantText(at: Date, timeZone?: string): string {
  const f = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone })
  return `${f.format(at)}${timeZone === 'UTC' ? ' UTC' : ''}`
}

// D-33 Q1 (a): «reconstruido a las <hora>, después de sellarse este bucket».
// The viewer reads the same fact without «bucket» or «sellar».
export function rebuiltText(at: Date, a: Audience, timeZone?: string): string {
  const hour = `${hourText(at, timeZone)}${timeZone === 'UTC' ? ' UTC' : ''}`
  return a === 'technical'
    ? `reconstruido a las ${hour}, después de sellarse este bucket`
    : `reconstruido a las ${hour}, después de cerrarse este periodo`
}

// D-33 Q2 (a): only when the channel declares coverage_records.
export function unvouchedText(a: Audience): string {
  return a === 'technical' ? 'unvouched' : 'sin respaldo del origen'
}

export function unvouchedTitle(a: Audience): string {
  return a === 'technical'
    ? 'El canal declara coverage_records y ningún registro de cobertura respalda este bucket.'
    : 'Estas cifras no tienen el respaldo de la fuente.'
}

// ── Alerts ───────────────────────────────────────────────────────────────────

export type AlertRow = {
  alert_id: string
  alert_type: string
  severity: string
  created_at: Date
  escalates_alert_id: string | null
  channel_id: string
  actor_type: string | null
  bucket_start: Date
  value_at_firing: number | null
  value_now: number | null
  bound: number | null
  rebuilt_after_firing: boolean
}

const figure = (v: number | null) => (v === null ? '—' : String(v))

// The figure the alert fired on beside the one the cell shows now (§6). The
// current figure is null when the cell is not observed: the em dash, not 0.
export function alertComparison(
  a: Pick<AlertRow, 'value_at_firing' | 'value_now' | 'rebuilt_after_firing'>, audience: Audience,
): { atFiring: string; now: string; note: string | null } {
  return {
    atFiring: figure(a.value_at_firing),
    now: figure(a.value_now),
    note: a.rebuilt_after_firing
      ? (audience === 'technical'
        ? 'El bucket se reconstruyó después de disparar la alerta; la cifra al disparar no se reescribe.'
        : 'Las cifras de este periodo se recalcularon después de la alerta.')
      : null,
  }
}

// ── Cell detail (bob_cell_detail) ────────────────────────────────────────────

export type CellDetail = {
  channel_id: string
  metric: string
  actor_type: string | null
  bucket_start: Date
  state: ActorStateName
  reasons: string[]
  value: number | null
  provisional: boolean
  liveness_source: LivenessSource
  sealed: boolean | null
  computed_at: Date | null
  source_watermark: Date | null
  feeder_version: string | null
  lag_seconds: number | null
  affected_frame: Record<string, unknown> | null
  rebuilt_at: Date | null
  unvouched: boolean
}
