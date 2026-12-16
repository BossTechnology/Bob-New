// BOB-50 1.6: the period and the channels of the dashboard, carried in the URL
// (?periodo, desde, hasta, tz, canales) so the server reads what is shown. Pure.
import type { Query } from './projection-reader.ts'

export const PERIODOS = [
  ['ahora', 'Ahora', 'now'], ['hoy', 'Hoy', 'today'], ['semana', 'Esta Semana', 'week'],
  ['mes', 'Este Mes', 'month'], ['personalizado', 'Personalizado', null],
] as const
export type Periodo = (typeof PERIODOS)[number][0]

export type Filtros = {
  periodo: Periodo
  // Ahora and Hoy are live: they refresh and wear their limits' colours.
  vivo: boolean
  q: Query
  // null: every channel. An empty list: none (FR-03).
  canales: string[] | null
}

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export const NINGUNO = 'ninguno'

export function leerFiltros(search: Search): Filtros {
  const pedido = one(search.periodo)
  const def = PERIODOS.find(([id]) => id === pedido) ?? PERIODOS[0]
  const [periodo, , range] = def
  const tz = one(search.tz)
  const q: Query = range ? { range, tz } : { from: one(search.desde), to: one(search.hasta) }
  const c = one(search.canales)
  return {
    periodo,
    vivo: periodo === 'ahora' || periodo === 'hoy',
    q,
    canales: c === undefined || c === '' ? null : c === NINGUNO ? [] : c.split(','),
  }
}

// Unknown ids are ignored; a list with none we know reads as every channel,
// never as none: none is only ever said with «ninguno».
export function elegidos<T extends { id: string }>(channels: T[], canales: string[] | null): T[] {
  if (canales === null) return channels
  const out = channels.filter((c) => canales.includes(c.id))
  return out.length === 0 && canales.length > 0 ? channels : out
}

// The query string after ticking or unticking one channel.
export function conCanal(consulta: string, todos: string[], marcados: string[], id: string): string {
  const next = todos.filter((x) => (x === id ? !marcados.includes(id) : marcados.includes(x)))
  const p = new URLSearchParams(consulta)
  if (next.length === todos.length) p.delete('canales')
  else p.set('canales', next.length === 0 ? NINGUNO : next.join(','))
  return p.toString()
}
