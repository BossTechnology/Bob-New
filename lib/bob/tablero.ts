// The dashboard at `/` (BOB-50): what it derives from what was read. Pure: no
// React, no database. The rule is the screens' one (contract §5): a figure
// with no row is never painted as 0.
import type { AvailableRead } from './available-db.ts'
import { BOBEE_URL_VAR } from './bobee.ts'
import type { CellState, RowTotalsRead } from './cell-state.ts'
import { buildMatrix, type Cell, type Channel, type CountAggregate, type DurationAggregate, type MatrixRow } from './matrix.ts'
import { nivelesDe, type Nivel } from './tablero-alertas.ts'
import type { StatusRow } from './thresholds.ts'
import { paintCell, sentimentLabel, type Audience, type Paint } from './screen-copy.ts'
import { buildInteractions, SENTIMENT_STATES, type DurationByChannel, type SentimentState } from './screens.ts'
import { shareText, sourceView, type RollupRow, type SourceName, type SourceView } from './sentiment.ts'

type Env = Record<string, string | undefined>

// The bee opens BObee only where the box has its service configured.
export const bobeeConfigured = (env: Env = process.env) => !!env[BOBEE_URL_VAR]

export type TableroRead = {
  channels: Channel[]
  selected: Channel[]
  window: { from: Date; to: Date; channelIds: string[] }
  watermark: Date | null
  durations: DurationByChannel[]
  previous: DurationByChannel[]
  cells: CellState[] | null
  // The states could not be read for this window: no row totals.
  sinEstados?: boolean
  counts: CountAggregate[]
  responseTimes: DurationAggregate[]
  totals: RowTotalsRead
  available: AvailableRead
  // null: no Slice 4 in this database.
  sentiment: RollupRow[] | null | 'unreadable'
  // null: not the live view, so nothing is coloured.
  status: StatusRow[] | null | 'unreadable'
  // The metrics whose limit is a time (BOb-engine 0.2).
  duraciones?: string[]
}

// A cell as the dashboard paints it: the viewer's short word for everyone (the
// columns are narrow), and the technical reading in the tooltip for who may
// read it.
export function paint(cell: Cell, a: Audience, format?: (v: number) => string): Paint {
  const short = paintCell(cell, 'viewer', { format })
  if (a === 'viewer') return short
  const long = paintCell(cell, 'technical', { format })
  const detail = long.tone === short.tone && long.text === short.text ? long.title : [long.text, long.title].filter(Boolean).join('\n')
  return { ...short, title: detail || short.title }
}

// «9.0» and «min», apart, as the demo sets them.
export function durationParts(ms: number): { value: string; unit: string } {
  if (ms < 60_000) return { value: String(Math.round(ms / 1000)), unit: 's' }
  const min = ms / 60_000
  return { value: min < 10 ? min.toFixed(1) : String(Math.round(min)), unit: 'min' }
}

export type ChannelView = { id: string; name: string; icon: string; checked: boolean; count: Paint; volume: number }

// The demo's icons (public/tablero/), by bob.channels.channel_type; a type
// with no icon of its own reads as a chat.
const CHANNEL_ICONS: Record<string, string> = {
  whatsapp: 'canal-whatsapp.png', voice: 'canal-voice.png', phone: 'canal-voice.png', chat: 'canal-chat.png',
  web: 'canal-forms.png', website: 'canal-forms.png', forms: 'canal-forms.png', app: 'canal-app.png',
  bot: 'canal-bot.svg', email: 'canal-email.svg', social: 'canal-social.png', tickets: 'canal-tickets.png',
  google: 'canal-google.png', reddit: 'canal-reddit.png', retail: 'canal-retail.png',
}
export const channelIcon = (type: string) => `/tablero/${CHANNEL_ICONS[type] ?? 'canal-chat.png'}`

export type AverageView = {
  value: Paint
  unit: string
  // Past or near its limit (Tiempo Prom. is interaction_duration).
  nivel?: Nivel
  // Against the window before. null when either has no average.
  trend: 'sube' | 'baja' | null
}

export type InteractionsView = { channels: ChannelView[]; activos: string | null; average: AverageView }

const mean = (d: DurationByChannel[]) => {
  const n = d.reduce((s, x) => s + x.n, 0)
  return n > 0 ? d.reduce((s, x) => s + x.sum_ms, 0) / n : null
}

// FR-03: with no channel chosen, everything on the board reads zero.
export const sinCanales = (read: Pick<TableroRead, 'channels' | 'selected'>) =>
  read.channels.length > 0 && read.selected.length === 0
const CERO: Paint = { tone: 'zero', text: '0', title: 'No hay canales elegidos.' }

// Canales: closed conversations per channel, every channel whether chosen or
// not. Tiempo Prom.: over the chosen ones.
export function interactionsView(read: TableroRead, a: Audience): InteractionsView {
  const chosen = new Set(read.selected.map((c) => c.id))
  const all = buildInteractions(read.durations, read.channels, read.cells)
  const mine = read.durations.filter((d) => chosen.has(d.channel_id))
  const screen = buildInteractions(mine, read.selected, read.cells)
  const avg = screen.avgDuration
  const shown = avg.kind === 'value' && (!avg.state || avg.state.state === 'observed') ? avg.value : null
  const before = mean(read.previous.filter((d) => chosen.has(d.channel_id)))
  const value = sinCanales(read) ? CERO : paint(avg, a, (v) => durationParts(v).value)
  const views = all.byChannel.map(({ channel, closed }) => ({
      id: channel.id, name: channel.name, icon: channelIcon(channel.type), checked: chosen.has(channel.id),
      count: paint(closed, a),
      volume: read.durations.find((d) => d.channel_id === channel.id)?.n ?? 0,
    }))
  return {
    // The chosen ones first, by volume, as the demo orders them.
    channels: views.sort((x, y) => Number(y.checked) - Number(x.checked) || y.volume - x.volume),
    activos: chosen.size < read.channels.length ? `${chosen.size} de ${read.channels.length} canales activos` : null,
    average: {
      value,
      nivel: value.tone === 'value'
        ? nivelesDe(Array.isArray(read.status) ? read.status : [], read.duraciones).fila.get('interaction_duration')
        : undefined,
      unit: shown === null ? '' : durationParts(shown).unit,
      trend: shown === null || before === null || shown === before ? null : shown > before ? 'sube' : 'baja',
    },
  }
}

// ── Rendimiento ─────────────────────────────────────────────────────────────

// The three the dashboard shows. AREP exists in the model and has no column.
export const VISIBLE_ACTORS = ['user', 'asa', 'human'] as const
export type VisibleActor = (typeof VISIBLE_ACTORS)[number]

export type RendimientoRow = {
  id: string
  label: string
  icon: string | null
  total: Paint
  cells: Record<VisibleActor, Paint>
  // Against its limit, as bob_threshold_status answered. Only on a figure.
  nivel: Partial<Record<'total' | VisibleActor, Nivel>>
}

const ROW_ICONS: Record<string, string> = {
  resolved: 'metrica-check.png', abandoned: 'metrica-abandon.png', disambiguation: 'metrica-disambig.png',
  escalations: 'metrica-escalate.png', hallucinations: 'metrica-halluc.png', abandoned_in_queue: 'metrica-abandon.png',
}

// Whole percentages that add up to 100 (largest remainder). Rounding each on
// its own would leave 99 or 101 on the screen.
export function shares(values: number[]): number[] | null {
  const total = values.reduce((s, v) => s + v, 0)
  if (total <= 0) return null
  const exact = values.map((v) => (v * 100) / total)
  const out = exact.map(Math.floor)
  const left = 100 - out.reduce((s, v) => s + v, 0)
  exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, left).forEach(([, i]) => { out[i] += 1 })
  return out
}

const NOT_RECEIVED: Paint = { tone: 'noRow', text: '—', title: 'BOb todavía no recibe este dato.' }
const EMPTY: Paint = { tone: 'empty', text: '' }

// A count cell that holds a figure reads as its share of what the three visible
// actors add up to; the count itself is in the tooltip. Any other cell keeps
// the word bob answered with, and takes no part of the 100.
function countCells(row: MatrixRow, a: Audience): Record<VisibleActor, Paint> {
  const painted = VISIBLE_ACTORS.map((actor) => paint(row.cells[actor], a))
  const counted = painted.map((p) => p.tone === 'value' || p.tone === 'zero')
  const values = VISIBLE_ACTORS.map((actor) => {
    const c = row.cells[actor]
    return c.kind === 'value' ? c.value : 0
  }).filter((_, i) => counted[i])
  const pct = shares(values)
  let next = 0
  return Object.fromEntries(VISIBLE_ACTORS.map((actor, i) => {
    const p = painted[i]
    if (!counted[i] || !pct) return [actor, p]
    const at = next++
    return [actor, { ...p, text: `${pct[at]}%`, title: [`${values[at]} en el periodo`, p.title].filter(Boolean).join('\n') }]
  })) as Record<VisibleActor, Paint>
}

const duration = (v: number) => {
  const d = durationParts(v)
  return `${d.value} ${d.unit}`
}

export function rendimientoView(read: TableroRead, a: Audience): RendimientoRow[] {
  const matrix = buildMatrix(read.counts, read.responseTimes, read.selected, read.cells, read.totals, read.available)
  const each = (f: (actor: VisibleActor) => Paint) =>
    Object.fromEntries(VISIBLE_ACTORS.map((actor) => [actor, f(actor)])) as Record<VisibleActor, Paint>
  const niveles = nivelesDe(Array.isArray(read.status) ? read.status : [], read.duraciones)
  const conCifra = (p: Paint) => p.tone === 'value' || p.tone === 'zero'
  const nivelDe = (metric: string | undefined, total: Paint, cells: Record<VisibleActor, Paint>): RendimientoRow['nivel'] => {
    const out: RendimientoRow['nivel'] = {}
    if (!metric) return out
    const fila = niveles.fila.get(metric)
    if (fila && conCifra(total)) out.total = fila
    for (const x of VISIBLE_ACTORS) {
      const n = niveles.celda.get(`${metric}:${x}`)
      if (n && conCifra(cells[x])) out[x] = n
    }
    return out
  }
  return matrix.rows.map((row) => {
    const { id, label, table } = row.spec
    const base = { id, label, icon: ROW_ICONS[id] ? `/tablero/${ROW_ICONS[id]}` : null, nivel: {} }
    if (sinCanales(read)) {
      const total = id === 'available' || table === 'proj_durations' ? EMPTY : CERO
      return { ...base, total, cells: each(() => CERO) }
    }
    if (id === 'quality') return { ...base, total: { ...NOT_RECEIVED, text: 'Sin dato' }, cells: each(() => NOT_RECEIVED) }
    if (id === 'available') return { ...base, total: EMPTY, cells: each((x) => paint(row.cells[x], a)) }
    // A mean is per actor; there is no mean over actors (§6.3).
    if (table === 'proj_durations') {
      const cells = each((x) => paint(row.cells[x], a, duration))
      return { ...base, total: EMPTY, cells, nivel: nivelDe(row.spec.metric, EMPTY, cells) }
    }
    const total = paint(row.total, a)
    const cells = countCells(row, a)
    return { ...base, total, cells, nivel: nivelDe(row.spec.metric, total, cells) }
  })
}

// ── Ánimo y sentimiento ─────────────────────────────────────────────────────

export type Varilla = { share: number; title: string } | null

export type EstadoView = {
  id: SentimentState
  name: string
  orga: Varilla
  meca: Varilla
  // The blend's share, or «—»: ORGA and MECA are never added up here.
  mezcla: { text: string; title?: string }
}

export type SentimientoView =
  | { kind: 'sin_dato'; porque: string }
  | { kind: 'estados'; estados: EstadoView[]; notas: { text: string; title?: string; alert: boolean }[] }

const SOURCE_NAME: Record<SourceName, string> = { orga: 'ORGA', meca: 'MECA', blended: 'Mezcla' }

export function sentimientoView(read: TableroRead, a: Audience): SentimientoView {
  if (sinCanales(read)) {
    const estados = SENTIMENT_STATES.map((s): EstadoView => ({
      id: s, name: sentimentLabel(s, 'viewer'), orga: null, meca: null, mezcla: { text: '0 %', title: 'No hay canales elegidos.' },
    }))
    return { kind: 'estados', estados, notas: [] }
  }
  const rows = read.sentiment
  if (rows === 'unreadable') return { kind: 'sin_dato', porque: 'BOb no pudo leer el sentimiento en este momento.' }
  if (rows === null || rows.length === 0) return { kind: 'sin_dato', porque: 'BOb todavía no recibe este dato.' }
  const views = new Map<SourceName, SourceView>(rows.map((r) => [r.source, sourceView(r, a, rows)]))
  const item = (source: SourceName, state: SentimentState) => {
    const v = views.get(source)
    if (v?.kind !== 'distribution') return null
    const i = v.items.find((x) => x.state === state)
    return i ? { ...i, provisional: v.provisional } : null
  }
  const stem = (source: 'orga' | 'meca', state: SentimentState): Varilla => {
    const i = item(source, state)
    if (!i) return null
    const sessions = i.count === null ? '' : ` · ${i.count} lecturas`
    return { share: i.share, title: `${SOURCE_NAME[source]}: ${shareText(i.share)}${sessions}` }
  }
  const estados = SENTIMENT_STATES.map((s): EstadoView => {
    const blend = item('blended', s)
    return {
      id: s,
      name: sentimentLabel(s, 'viewer'), // the demo's names, for everyone
      orga: stem('orga', s),
      meca: stem('meca', s),
      mezcla: blend
        ? { text: `${shareText(blend.share)}${blend.provisional ? '*' : ''}`, title: 'Mezcla de ORGA y MECA' }
        : { text: '—', title: 'No hay mezcla de ORGA y MECA en este periodo.' },
    }
  })
  // A source with no distribution says why, instead of leaving a bare gap.
  const notas = (['orga', 'meca'] as const).flatMap((source) => {
    const v = views.get(source)
    if (!v) return [{ text: `${SOURCE_NAME[source]}: sin registros`, alert: false }]
    if (v.kind === 'distribution') return v.gap ? [{ text: `${SOURCE_NAME[source]}: ${v.gap}`, alert: true }] : []
    return [{ text: `${SOURCE_NAME[source]}: ${v.paint.text || '—'}`, title: v.paint.title, alert: v.paint.tone === 'notConfigured' }]
  })
  return { kind: 'estados', estados, notas }
}
