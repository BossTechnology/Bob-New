// The peak windows of the dashboard's Configuración tab: the demo offers three
// day sets per window, and the engine (3.5) stores a list of ISO days (1 = Monday)
// under `days`, or none for every day. Pure.
import type { PeakWindow } from './thresholds.ts'

export const GRUPOS_DE_DIAS = { weekdays: 'Entre semana', weekends: 'Fines de semana', all: 'Todos los días' } as const
export type GrupoDeDias = keyof typeof GRUPOS_DE_DIAS | 'custom'

const SEMANA = [1, 2, 3, 4, 5]
const FINDE = [6, 7]

export function diasDeGrupo(g: keyof typeof GRUPOS_DE_DIAS): number[] | undefined {
  return g === 'weekdays' ? [...SEMANA] : g === 'weekends' ? [...FINDE] : undefined
}

const mismos = (a: number[], b: number[]) => a.length === b.length && b.every((d) => a.includes(d))

// A window with no list, or with all seven, is every day. A set the demo has no
// word for (a row written some other way) stays what it is: `custom`.
export function grupoDeVentana(w: PeakWindow): GrupoDeDias {
  const d = w.days
  if (!Array.isArray(d) || d.length === 0 || mismos(d, [1, 2, 3, 4, 5, 6, 7])) return 'all'
  if (mismos(d, SEMANA)) return 'weekdays'
  if (mismos(d, FINDE)) return 'weekends'
  return 'custom'
}

export function conGrupo(w: PeakWindow, g: keyof typeof GRUPOS_DE_DIAS): PeakWindow {
  const days = diasDeGrupo(g)
  return { start: w.start, end: w.end, ...(days ? { days } : {}) }
}

export const MODOS_PICO = { manual: 'Manual', observed: 'Observado', off: 'Apagado' } as const

// A new window, as the demo adds it: 09:00 to 11:00 on weekdays. Where the engine
// cannot store days (before 3.5) it is every day, the only thing it can keep.
export function nuevaVentana(conDias: boolean): PeakWindow {
  const w: PeakWindow = { start: '09:00', end: '11:00' }
  return conDias ? conGrupo(w, 'weekdays') : w
}
