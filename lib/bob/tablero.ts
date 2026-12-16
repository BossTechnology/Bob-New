// The dashboard at `/` (BOB-50): what it derives from what was read. Pure: no
// React, no database. The rule is the screens' one (contract §5): a figure
// with no row is never painted as 0.
import { BOBEE_URL_VAR } from './bobee.ts'
import type { CellState } from './cell-state.ts'
import type { Cell, Channel } from './matrix.ts'
import { paintCell, type Audience, type Paint } from './screen-copy.ts'
import { buildInteractions, type DurationByChannel } from './screens.ts'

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

export type ChannelView = { id: string; name: string; icon: string; checked: boolean; count: Paint }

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
  // Against the window before. null when either has no average.
  trend: 'sube' | 'baja' | null
}

export type InteractionsView = { channels: ChannelView[]; average: AverageView }

const mean = (d: DurationByChannel[]) => {
  const n = d.reduce((s, x) => s + x.n, 0)
  return n > 0 ? d.reduce((s, x) => s + x.sum_ms, 0) / n : null
}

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
  const value = paint(avg, a, (v) => durationParts(v).value)
  return {
    channels: all.byChannel.map(({ channel, closed }) => ({
      id: channel.id, name: channel.name, icon: channelIcon(channel.type), checked: chosen.has(channel.id),
      count: paint(closed, a),
    })),
    average: {
      value,
      unit: shown === null ? '' : durationParts(shown).unit,
      trend: shown === null || before === null || shown === before ? null : shown > before ? 'sube' : 'baja',
    },
  }
}
