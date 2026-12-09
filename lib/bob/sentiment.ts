// Slice 4 on the web (BOb-engine docs/slice-4-sentiment.md, §13 is what was
// built): the sentiment panel. Pure: no React, no database.
//
// The rules are the database's. Whether a sentiment cell exists and in what
// state is bob_cell_state (Slice 3), read through bob_sentiment_panel and
// bob_sentiment_rollup; the blend of ORGA and MECA with the organization's
// mechanical weight is computed by the base when it reads, and stored nowhere.
// This file turns the counts into shares (PR-1: the base returns counts, the
// share is the application's), the states into words, and the weight form
// into a number. The weight's range is the base's CHECK: a refusal reaches
// the screen as the base said it (dbRefusal).
//
// Nothing here knows how a label is produced, who produces it, or whether a
// per-source switch exists: that is D55, not signed (§2, §9).
import { STATE_LABEL, reasonSummary, reasonText, type CellStateName } from './cell-state.ts'
import { VIEWER_PROVISIONAL, VIEWER_WORD, onlyUndeclared, type Audience, type Paint } from './screen-copy.ts'
import { SENTIMENT_STATES, type SentimentState } from './screens.ts'

export { SENTIMENT_STATES }
export type SourceName = 'orga' | 'meca' | 'blended'
export const SOURCES: SourceName[] = ['orga', 'meca', 'blended']
export type SentimentCounts = Record<SentimentState, number | null>

// What the panel and the rollup share for one source.
export type SourceRow = {
  source: SourceName
  state: CellStateName
  reasons: string[]
  provisional: boolean
  // reading_count per state: NULL unless the cell is observed.
  counts: SentimentCounts
  labelled: number | null
  // The base's shares, on a blended row only.
  shares: SentimentCounts
}

export type Failures = {
  abstained: number | null
  classifier_down: number | null
  label_missing: number | null
  customer_turns: number | null
}

// One row of bob.bob_sentiment_panel: per (channel, source, bucket).
export type PanelRow = SourceRow & Failures & {
  channel_id: string
  bucket_start: Date
  closing: SentimentCounts
}

// One row of bob.bob_sentiment_rollup: per source over channels and time.
export type RollupRow = SourceRow & { blend_partial: string[] | null }

// The columns read, named (never SELECT *): a column the base adds later
// cannot change what is read. A guard pins that no sixth state hides here.
export const PANEL_COLUMNS = [
  'channel_id', 'source', 'bucket_start', 'state', 'reasons', 'provisional',
  's0_count', 's1_count', 's2_count', 's3_count', 's4_count', 'labelled',
  's0_share', 's1_share', 's2_share', 's3_share', 's4_share',
  'closing_s0_count', 'closing_s1_count', 'closing_s2_count', 'closing_s3_count', 'closing_s4_count',
  'abstained', 'classifier_down', 'label_missing', 'customer_turns',
] as const
export const ROLLUP_COLUMNS = [
  'source', 'state', 'reasons', 'provisional',
  's0_count', 's1_count', 's2_count', 's3_count', 's4_count', 'labelled',
  's0_share', 's1_share', 's2_share', 's3_share', 's4_share', 'blend_partial',
] as const

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const perState = (r: Record<string, unknown>, col: (s: SentimentState) => string): SentimentCounts =>
  Object.fromEntries(SENTIMENT_STATES.map((s) => [s, num(r[col(s)])])) as SentimentCounts

function sourceRow(r: Record<string, unknown>): SourceRow {
  return {
    source: r.source as SourceName,
    state: r.state as CellStateName,
    reasons: (r.reasons as string[] | null) ?? [],
    provisional: r.provisional === true,
    counts: perState(r, (s) => `${s}_count`),
    labelled: num(r.labelled),
    shares: perState(r, (s) => `${s}_share`),
  }
}

export function toPanelRow(r: Record<string, unknown>): PanelRow {
  return {
    ...sourceRow(r),
    channel_id: r.channel_id as string,
    bucket_start: new Date(r.bucket_start as string | Date),
    closing: perState(r, (s) => `closing_${s}_count`),
    abstained: num(r.abstained), classifier_down: num(r.classifier_down),
    label_missing: num(r.label_missing), customer_turns: num(r.customer_turns),
  }
}

export function toRollupRow(r: Record<string, unknown>): RollupRow {
  return { ...sourceRow(r), blend_partial: (r.blend_partial as string[] | null) ?? null }
}

// ── Painting one source ──────────────────────────────────────────────────────

export type DistributionItem = { state: SentimentState; count: number | null; share: number }

export type SourceView =
  // Not observed, not configured, pending, not applicable: no figure at all.
  | { kind: 'absent'; paint: Paint }
  // Observed with labelled = 0: a real zero, which is not a distribution (§4).
  | { kind: 'no_readings'; paint: Paint }
  | { kind: 'distribution'; items: DistributionItem[]; provisional: boolean; gap: string | null }

const VIEWER_NONE = 'No hay lecturas de ánimo en este periodo.'

// The viewer's gray «No se mide aquí» (Henry, 2026-12-08, BOB-20 decision 4:
// the gray of #86 on the Sentiment screen). Same rule as the other screens:
// gray only when every reason is a capability no chosen channel declares.
// The blend has no capability of its own: it is gray only when each source it
// lacks (`blend_source_absent:<source>`) is itself gray among its siblings.
// Without the siblings it cannot tell, and stays red.
export function notMeasured(r: SourceRow, siblings: readonly SourceRow[] = []): boolean {
  if (r.state !== 'not_configured') return false
  if (onlyUndeclared(r.reasons)) return true
  if (r.source !== 'blended' || r.reasons.length === 0) return false
  return r.reasons.every((reason) => {
    const [code, source] = reason.split(':', 2)
    if (code !== 'blend_source_absent') return false
    const s = siblings.find((x) => x.source === source)
    return s !== undefined && s.source !== 'blended' && notMeasured(s)
  })
}

const VIEWER_NOT_MEASURED = 'Ninguno de los canales elegidos mide el ánimo de esta fuente.'

function absentPaint(r: SourceRow, a: Audience, siblings: readonly SourceRow[]): Paint {
  const tech = a === 'technical'
  const title = tech ? [STATE_LABEL[r.state], ...r.reasons.map(reasonText)].join('\n') : undefined
  switch (r.state) {
    case 'not_applicable':
      return { tone: 'empty', text: tech ? STATE_LABEL.not_applicable : '', title }
    case 'not_configured':
      if (tech) return { tone: 'notConfigured', text: reasonSummary(r.reasons) || STATE_LABEL.not_configured, title }
      return notMeasured(r, siblings)
        ? { tone: 'notMeasured', text: VIEWER_WORD.notMeasured, title: VIEWER_NOT_MEASURED }
        : { tone: 'notConfigured', text: VIEWER_WORD.inactive, title: 'La medición no está activada en los canales elegidos.' }
    case 'pending':
      return { tone: 'noRow', text: VIEWER_WORD.pending, title: tech ? title : 'El periodo aún se está cerrando.' }
    default:
      return tech
        ? { tone: 'noRow', text: '—', title, label: STATE_LABEL[r.state] ?? r.state }
        : { tone: 'noRow', text: VIEWER_WORD.none, title: VIEWER_NONE }
  }
}

// `siblings`: the other sources of the same scope (the rollup, or one channel's
// bucket), so the blend can say why a source is missing.
export function sourceView(r: SourceRow, a: Audience, siblings: readonly SourceRow[] = []): SourceView {
  if (r.state !== 'observed') return { kind: 'absent', paint: absentPaint(r, a, siblings) }
  const gap = r.reasons.includes('accounting_gap')
    ? (a === 'technical' ? reasonText('accounting_gap') : 'Las cuentas de este periodo no cuadran; se muestra lo leído, sin ajustar.')
    : null
  if (r.source === 'blended') {
    if (SENTIMENT_STATES.some((s) => r.shares[s] === null)) return { kind: 'absent', paint: absentPaint({ ...r, state: 'not_observed' }, a, siblings) }
    return {
      kind: 'distribution', provisional: r.provisional, gap,
      items: SENTIMENT_STATES.map((s) => ({ state: s, count: null, share: r.shares[s] as number })),
    }
  }
  if (r.labelled === null || r.labelled === 0) {
    return {
      kind: 'no_readings',
      paint: { tone: 'zero', text: 'Sin lecturas', title: a === 'technical' ? [STATE_LABEL.observed, ...r.reasons.map(reasonText)].join('\n') : VIEWER_NONE },
    }
  }
  const labelled = r.labelled
  return {
    kind: 'distribution', provisional: r.provisional, gap,
    items: SENTIMENT_STATES.map((s) => {
      const count = r.counts[s] ?? 0
      return { state: s, count, share: count / labelled }
    }),
  }
}

export const shareText = (share: number) => `${Math.round(share * 100)} %`
export const provisionalTitle = (a: Audience) => (a === 'technical' ? 'Incluye buckets sin sellar.' : VIEWER_PROVISIONAL)

// ── Label failures beside the distribution (§5) ──────────────────────────────

const FAILURES: [keyof Failures, string, string][] = [
  ['abstained', 'Abstenciones', 'abstained'],
  ['classifier_down', 'Clasificador caído', 'classifier_down'],
  ['label_missing', 'Etiqueta perdida', 'label_missing'],
  ['customer_turns', 'Turnos del cliente', 'customer_turns (el denominador)'],
]

export type FailureCell = { key: keyof Failures; label: string; text: string; title?: string }

// A NULL is «—» (nothing was written), never 0.
export function failureCells(f: Failures, a: Audience): FailureCell[] {
  return FAILURES.map(([key, label, code]) => ({
    key, label,
    text: f[key] === null ? '—' : String(f[key]),
    title: a === 'technical' ? (f[key] === null ? `${code}: sin fila` : code) : undefined,
  }))
}

// ── The mechanical weight (U1): one number per organization, NULL no blend ──

export type ParsedWeight = { ok: true; value: number | null } | { ok: false; error: string }

// Types only. Whether 1.5 is allowed is the base's CHECK. A comma is a
// decimal point («0,25»), but a group of three digits after it is a thousands
// separator («1,000»), which is refused rather than read as 1.
const NOT_A_NUMBER = 'El peso tiene que ser un número.'
const THOUSANDS = /^-?[1-9]\d{0,2}(?:,\d{3})+$/

export function parseWeight(body: unknown): ParsedWeight {
  if (!body || typeof body !== 'object' || !('weight' in body)) return { ok: false, error: 'Falta el peso.' }
  const w = (body as { weight: unknown }).weight
  if (w === null) return { ok: true, value: null }
  if (typeof w === 'number') return Number.isFinite(w) ? { ok: true, value: w } : { ok: false, error: NOT_A_NUMBER }
  if (typeof w !== 'string') return { ok: false, error: NOT_A_NUMBER }
  const raw = w.trim()
  if (raw === '') return { ok: true, value: null }
  if (THOUSANDS.test(raw)) return { ok: false, error: 'El peso tiene que ser un número entre 0 y 1 (con coma o punto decimal), o en blanco para no mezclar.' }
  const t = raw.replace(',', '.')
  if (!/^-?\d*\.?\d+$/.test(t)) return { ok: false, error: 'El peso tiene que ser un número entre 0 y 1, o en blanco para no mezclar.' }
  return { ok: true, value: Number(t) }
}

// The base's CHECK on the weight, said without the names of the table and the
// constraint. Any other refusal is not this one (null), and goes on to
// dbRefusal as for the thresholds.
const WEIGHT_CHECK = 'sentiment_config_mechanical_weight_check'
export function weightRefusal(e: unknown): { status: 422; error: string } | null {
  const constraint = e && typeof e === 'object' && 'constraint' in e ? (e as { constraint: unknown }).constraint : undefined
  return constraint === WEIGHT_CHECK ? { status: 422, error: 'El peso tiene que estar entre 0 y 1, o en blanco.' } : null
}

const pct = (x: number) => `${Math.round(x * 100)} %`

export function weightLine(w: number | null, a: Audience): string {
  if (w === null) {
    return a === 'technical'
      ? 'Peso mecánico: NULL, sin mezcla. ORGA y MECA se muestran por separado.'
      : 'Sin mezcla: lo que dijo el cliente y lo que mostró la interfaz se muestran por separado.'
  }
  const split = `ORGA ${pct(1 - w)}, MECA ${pct(w)}`
  return a === 'technical'
    ? `Peso mecánico ${w} (${split}). Se aplica al leer; cambiarlo vuelve a pintar el historial y no reescribe lecturas.`
    : `Mezcla: ${split}.`
}

export function blendPartialText(ids: string[] | null, channels: { id: string; name: string }[]): string | null {
  if (!ids || ids.length === 0) return null
  const names = ids.map((id) => channels.find((c) => c.id === id)?.name ?? 'otro canal')
  return `Sin mezcla en ${names.join(', ')}: falta una de las dos fuentes, así que la mezcla no los incluye.`
}

// D55 (who produces the label, the per-source switch, the auto-off) is not
// signed. The screen says so to the technical audience and invents none of it.
export const D55_PENDING =
  'Pendiente de decisión (D55): quién produce la etiqueta, el interruptor de sentimiento por fuente y su apagado automático. Esta pantalla no los muestra.'
